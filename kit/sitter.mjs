// Tree-sitter pass: functions, their outbound calls, decorators, imports and telling strings.
import { createRequire } from 'node:module';
import { Parser, Language } from 'web-tree-sitter';

const require = createRequire(import.meta.url);

const GRAMMARS = {
  typescript: 'tree-sitter-typescript/tree-sitter-typescript.wasm',
  tsx: 'tree-sitter-typescript/tree-sitter-tsx.wasm',
  javascript: 'tree-sitter-javascript/tree-sitter-javascript.wasm',
  python: 'tree-sitter-python/tree-sitter-python.wasm',
  go: 'tree-sitter-go/tree-sitter-go.wasm',
  java: 'tree-sitter-java/tree-sitter-java.wasm',
  csharp: 'tree-sitter-c-sharp/tree-sitter-c_sharp.wasm',
};

const FUNCTION_TYPES = new Set([
  'function_declaration', 'generator_function_declaration', 'method_definition', // js/ts
  'arrow_function', 'function_expression',
  'function_definition', // python
  'method_declaration', 'constructor_declaration', // go, java, c#
  'local_function_statement', // c#
]);
const CLASS_TYPES = new Set(['class_declaration', 'class_definition', 'interface_declaration', 'record_declaration']);
const CALL_TYPES = new Set([
  'call_expression', 'call', 'method_invocation', 'new_expression', 'object_creation_expression', 'invocation_expression',
]);
const IMPORT_TYPES = new Set(['import_statement', 'import_declaration', 'import_from_statement', 'import_spec', 'using_directive']);
const STRING_TYPES = new Set([
  'string', 'template_string', 'interpreted_string_literal', 'raw_string_literal', 'string_literal',
  'verbatim_string_literal', 'interpolated_string_expression',
]);
const DECORATOR_TYPES = new Set(['decorator', 'annotation', 'marker_annotation']);
const INTERESTING_STRING = /^\s*(SELECT|INSERT|UPDATE|DELETE)\b|https?:\/\/|^\/[\w:{}<>/-]+$|^\w+[._]\w+([._]\w+)*$/i;

let ready;
const languages = new Map();

async function parserFor(language) {
  ready ??= Parser.init();
  await ready;
  if (!languages.has(language)) languages.set(language, await Language.load(require.resolve(GRAMMARS[language])));
  const parser = new Parser();
  parser.setLanguage(languages.get(language));
  return parser;
}

const oneLine = (s, max = 120) => {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

function calleeOf(node) {
  if (node.type === 'method_invocation') {
    const object = node.childForFieldName('object');
    const name = node.childForFieldName('name')?.text ?? '';
    return object ? `${object.text}.${name}` : name;
  }
  const fn = node.childForFieldName('function')
    ?? node.childForFieldName('constructor')
    ?? node.childForFieldName('type');
  return fn?.text ?? '';
}

// Decorators sit beside or above the definition depending on the grammar.
function decoratorsOf(node) {
  const out = [];
  const collect = (n) => { if (n && DECORATOR_TYPES.has(n.type)) out.push(oneLine(n.text)); };
  for (let prev = node.previousNamedSibling; prev && DECORATOR_TYPES.has(prev.type); prev = prev.previousNamedSibling) collect(prev);
  if (node.parent?.type === 'decorated_definition') node.parent.namedChildren.forEach(collect);
  // C# attributes: [HttpPost("x")] is reported as @HttpPost("x") so the patterns stay shared.
  for (const list of node.namedChildren) {
    if (list.type !== 'attribute_list') continue;
    for (const a of list.namedChildren) if (a.type === 'attribute') out.push(oneLine(`@${a.text}`));
  }
  // Message-bus consumers are marked by the interface their class implements.
  if (node.type === 'method_declaration' && node.childForFieldName('name')?.text === 'Handle') {
    let type = node.parent;
    while (type && !CLASS_TYPES.has(type.type)) type = type.parent;
    if (type?.namedChildren.some((c) => c.type === 'base_list' && /IIntegrationEventHandler\b/.test(c.text))) {
      out.push('@integration_event_handler');
    }
  }
  for (const child of node.namedChildren) {
    collect(child);
    if (child.type === 'modifiers') child.namedChildren.forEach(collect);
  }
  // gRPC handlers carry no annotation; the generated request type gives them away.
  if (node.type === 'method_declaration' && /context\.Context.*\*pb\./.test(node.childForFieldName('parameters')?.text ?? '')) {
    out.push('@grpc_handler');
  }
  return [...new Set(out)];
}

function nameOf(node) {
  const own = node.childForFieldName('name');
  if (own) return own.text;
  const parent = node.parent;
  if (parent?.type === 'variable_declarator') return parent.childForFieldName('name')?.text ?? null;
  if (parent?.type === 'assignment_expression') return parent.childForFieldName('left')?.text ?? null;
  if (parent?.type === 'pair') return parent.childForFieldName('key')?.text ?? null;
  // Inline route handler: app.post('/x', async (req, res) => ...)
  if (parent?.type === 'arguments') {
    const call = parent.parent;
    const callee = calleeOf(call);
    const first = parent.namedChildren[0];
    if (first && STRING_TYPES.has(first.type)) return `${callee}(${first.text})`;
    return callee ? `${callee} callback` : null;
  }
  return null;
}

export async function analyzeFile(file) {
  const parser = await parserFor(file.language);
  const tree = parser.parse(file.text);
  const functions = [];
  const imports = [];
  const strings = [];
  // Calls outside any function (route registration, consumers) belong to the module.
  const module = { name: '<module>', line: 1, endLine: file.text.split('\n').length, decorators: [], calls: [] };

  const visit = (node, owner, className, classDecorators) => {
    let next = owner;
    if (CLASS_TYPES.has(node.type)) {
      className = node.childForFieldName('name')?.text ?? className;
      classDecorators = decoratorsOf(node);
    }
    if (FUNCTION_TYPES.has(node.type)) {
      const name = nameOf(node);
      if (name) {
        const receiver = node.type === 'method_declaration' && node.childForFieldName('receiver');
        const cls = receiver ? receiver.text.replace(/[()*]/g, '').trim().split(/\s+/).pop() : className;
        next = {
          name: cls ? `${cls}.${name}` : name,
          line: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
          decorators: [...(classDecorators ?? []), ...decoratorsOf(node)],
          calls: [],
        };
        functions.push(next);
      }
    }
    if (CALL_TYPES.has(node.type)) {
      const callee = oneLine(calleeOf(node));
      const args = node.childForFieldName('arguments');
      if (callee === 'require' && args?.namedChildren[0]) imports.push(`require(${args.namedChildren[0].text})`);
      if (callee) {
        next.calls.push({
          callee,
          line: node.startPosition.row + 1,
          arg: args?.namedChildren[0] ? oneLine(args.namedChildren[0].text, 80) : '',
        });
      }
    }
    if (IMPORT_TYPES.has(node.type) && node.type !== 'import_spec' && node.namedChildren[0]?.type !== 'import_spec_list') {
      imports.push(oneLine(node.text));
    } else if (node.type === 'import_spec') imports.push(oneLine(node.text));
    if (STRING_TYPES.has(node.type)) {
      const value = node.text.replace(/^[rbuf]*["'`]+|["'`]+$/gi, '');
      if (INTERESTING_STRING.test(value)) strings.push({ value: oneLine(value), line: node.startPosition.row + 1 });
    }
    for (const child of node.namedChildren) visit(child, next, className, classDecorators);
  };

  visit(tree.rootNode, module, null, null);
  tree.delete();
  parser.delete();
  if (module.calls.length) functions.unshift(module);
  return { path: file.path, functions, imports, strings };
}
