// dist/ts.js re-exports typescript/ast, which Node cannot expose as named exports.
import type * as TS from "../../../dist/ts.js";
import tsModule from "../../../dist/ts.js";
import * as tstl from "../../../dist/index.js";

const ts: typeof TS = tsModule;

const plugin: tstl.Plugin = {
    visitors: {
        [ts.SyntaxKind.ReturnStatement]: () => tstl.createReturnStatement([tstl.createBooleanLiteral(true)]),
    },
};

export default plugin;
