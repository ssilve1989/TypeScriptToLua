/**
 * This is a TS tranformer plugin that replaces any return statement to 'return true'.
 */
// dist/ts.js re-exports typescript/ast, which Node cannot expose as named exports.
import type * as TS from "../../../dist/ts.js";
import tsModule from "../../../dist/ts.js";

const ts: typeof TS = tsModule;

const replaceNode = (node: TS.Node) => {
    if (ts.isReturnStatement(node)) {
        return ts.factory.createReturnStatement(ts.factory.createTrue());
    }
};
const createTransformer = () => (context: TS.TransformationContext) => {
    const visit = (node: TS.Node): TS.Node => replaceNode(node) ?? ts.visitEachChild(node, visit, context);
    return (file: TS.SourceFile) => ts.visitNode(file, visit);
};
exports.default = createTransformer;
