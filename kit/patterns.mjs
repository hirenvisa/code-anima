// Single source of truth for infrastructure detection. Documented in references/patterns.md.
// `call` is matched against the callee text, `arg` against the first argument,
// `decorator` against decorator / annotation text. Order matters: first match wins.
// Generic verbs (get, find, send, create) require a telling receiver, so that
// map.get() is not reported as a database read.

const DB = String.raw`(repo(sitory)?|db|database|prisma|session|objects|pool|client|conn|cursor|collection|model|knex|store|tx|jdbc\w*|entitymanager)`;

export const PATTERNS = [
  { role: 'auth', call: /(^|\.)(jwt\.(verify|decode|Parse)\w*|passport\.authenticate|authenticate|requireAuth|verifyToken|checkPermission|ParseWithClaims)$/i },

  { role: 'queue_sub', decorator: /@(KafkaListener|RabbitListener|SqsListener|SqsConsumer|EventPattern|MessagePattern|shared_task|app\.task|celery\.task|integration_event_handler)/ },
  { role: 'queue_sub', call: /(consumer|channel|queue|subscriber|reader)\.(consume|subscribe|receiveMessage|run|ReadMessage)$|sqs\.receiveMessage/i },

  { role: 'scheduler', decorator: /@(Cron|Scheduled|periodic_task)/ },
  { role: 'scheduler', call: /(^|\.)(cron\.schedule|schedule\.every|AddFunc)$/ },

  { role: 'http_entry', decorator: /@(Get|Post|Put|Patch|Delete|GetMapping|PostMapping|PutMapping|DeleteMapping|RequestMapping|api_view|require_http_methods|GrpcMethod|grpc_handler|HttpGet|HttpPost|HttpPut|HttpPatch|HttpDelete)\b|@\w+\.(route|get|post|put|delete|patch)\(/ },
  { role: 'http_entry', call: /^(app|router|server|fastify|mux|r|e)\.(get|post|put|patch|delete|GET|POST|PUT|PATCH|DELETE|HandleFunc|add_route)$/, arg: /^["'`](\w+ )?\// },
  { role: 'http_entry', call: /^(http\.HandleFunc|pb\.Register\w+Server|Register\w+Server|path)$/ },

  // .NET: message bus, EF Core and StackExchange.Redis. Before the generic database rules.
  { role: 'queue_pub', call: /eventBus\w*\??\.Publish(Async)?$|\.PublishEventsThroughEventBusAsync$/i },
  { role: 'cache_read', call: /(database|redis)\w*\.(StringGet|HashGet|KeyExists)(Async)?$/i },
  { role: 'cache_write', call: /(database|redis)\w*\.(StringSet|HashSet|KeyDelete|KeyExpire)(Async)?$/i },
  { role: 'db_write', call: /(context|repository|unitOfWork)\w*(\.\w+)*\??\.(SaveChanges|SaveEntities|Add|Update|Remove)(Range)?(Async)?$/i },
  { role: 'db_read', call: /((?<!Http)context|repository|queries)\w*(\.\w+)*\??\.(Get|Find|Single|First|Where|ToList)\w*$/i },

  // After the entry decorators: a guarded route is still an entry point.
  { role: 'auth', decorator: /@(UseGuards|AuthGuard|PreAuthorize|Secured|login_required|permission_required|jwt_required|Authorize)\b/ },

  { role: 'cache_read', call: /(redis|cache|memcache|rdb)\w*(\([^)]*\))?\.(get|mget|hget|hgetall|exists|getAsync)$/i },
  { role: 'cache_write', call: /(redis|cache|memcache|rdb)\w*(\([^)]*\))?\.(set|setex|setEx|put|hset|del|delete|expire)$/i },

  { role: 'queue_pub', call: /(producer|kafka\w*|channel|sns|sqs|queue|publisher|nats|bus|eventEmitter)(\([^)]*\))?\.(publish|send|produce|sendMessage|sendToQueue|emit|WriteMessages|add)$|\.(delay|apply_async|sendToQueue|WriteMessages)$/i },

  { role: 'storage', call: /(s3\w*|storage|bucket|blob\w*)[\w.]*\.(putObject|getObject|upload\w*|download\w*|send|put_object|get_object|PutObject|GetObject)$|^fs\.(writeFile\w*|createWriteStream)$/i },

  { role: 'db_write', call: new RegExp(`${DB}[\\w.()]*\\.(save|insert\\w*|create\\w*|upsert|update\\w*|delete\\w*|persist|add|commit|Exec|ExecContext)$`, 'i') },
  { role: 'db_write', call: /\.(query|execute|raw|Exec|ExecContext|QueryRow|QueryRowContext)$/i, arg: /^[rf]?["'`]+\s*(INSERT|UPDATE|DELETE)\b/i },
  { role: 'db_read', call: new RegExp(`${DB}[\\w.()]*\\.(find\\w*|get|filter|all|first|count|query\\w*|fetch\\w*|select|where|execute|Query|QueryContext|QueryRow\\w*)$`, 'i') },
  { role: 'db_read', call: /\.(query|execute|raw|Query|QueryRow|QueryRowContext)$/i, arg: /^[rf]?["'`]+\s*SELECT\b/i },

  { role: 'external_api', call: /^(fetch|axios(\.\w+)?|requests\.(get|post|put|delete|patch)|httpx\.(get|post|put|delete|patch)|http\.(Get|Post|NewRequest\w*))$|(restTemplate|webClient|httpService|stripe|twilio|sendgrid)[\w.]*$/i },
];
