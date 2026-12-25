# Layout

Lanes, left to right: ENTRY, GATE, LOGIC, DATA READ, DATA WRITE, EXTERNAL. Empty lanes take no
space. A chain of calls inside one lane gets one column per step. Error nodes sit under the
node that raises them.

Edges are cubic beziers. A sync edge that would cross a node hops above the diagram; async and
backward edges dip below it.

Under 620 px of canvas width, nodes stack in one column in flow order.

Topic flows name their lanes and give each node a lane number, then use the same routing.
