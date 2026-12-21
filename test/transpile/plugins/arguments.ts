// dist/ts.js re-exports typescript/ast, which Node cannot expose as named exports.
import type * as TS from "../../../dist/ts.js";
import tsModule from "../../../dist/ts.js";
import * as tstl from "../../../dist/index.js";

const ts: typeof TS = tsModule;

interface Options {
    name: string;
    option: boolean;
}

export default function plugin(options: Options): tstl.Plugin {
    return {
        visitors: {
            [ts.SyntaxKind.ReturnStatement]: () =>
                tstl.createReturnStatement([
                    tstl.createTableExpression([
                        tstl.createTableFieldExpression(
                            tstl.createStringLiteral(options.name),
                            tstl.createStringLiteral("name")
                        ),
                        tstl.createTableFieldExpression(
                            tstl.createBooleanLiteral(options.option),
                            tstl.createStringLiteral("option")
                        ),
                    ]),
                ]),
        },
    };
}
