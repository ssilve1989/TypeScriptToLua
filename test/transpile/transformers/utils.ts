// dist/ts.js re-exports typescript/ast, which Node cannot expose as named exports.
import type * as TS from "../../../dist/ts.js";
import tsModule from "../../../dist/ts.js";

const ts: typeof TS = tsModule;

export function visitAndReplace<T extends TS.Node>(context: TS.TransformationContext, node: T, visitor: TS.Visitor): T {
    const visit: TS.Visitor = node => visitor(node) ?? ts.visitEachChild(node, visit, context);
    return ts.visitEachChild(node, visit, context);
}
