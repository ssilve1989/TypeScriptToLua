// dist/ts.js re-exports typescript/ast, which Node cannot expose as named exports.
import type * as TS from "../../../dist/ts.js";
import tsModule from "../../../dist/ts.js";
import * as tstl from "../../../dist/index.js";

const ts: typeof TS = tsModule;

const plugin: tstl.Plugin = {
    afterPrint(
        program: TS.Program,
        options: tstl.CompilerOptions,
        emitHost: tstl.EmitHost,
        result: tstl.ProcessedFile[]
    ) {
        void program;
        void options;
        void emitHost;

        for (const file of result) {
            file.code = "-- Comment added by afterPrint plugin\n" + file.code;
        }
    },
};

export default plugin;
