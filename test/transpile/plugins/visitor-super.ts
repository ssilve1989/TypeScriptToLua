import * as ts from "../../../src/ts";
import * as tstl from "../../../src";

const plugin: tstl.Plugin = {
    visitors: {
        [ts.SyntaxKind.StringLiteral](node, context) {
            const result = context.superTransformExpression(node);

            if (tstl.isStringLiteral(result)) {
                result.value = "bar";
            }

            return result;
        },
    },
};

export default plugin;
