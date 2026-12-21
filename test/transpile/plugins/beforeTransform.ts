// dist/ts.js re-exports typescript/ast, which Node cannot expose as named exports.
import type * as TS from "../../../dist/ts.js";
import tsModule from "../../../dist/ts.js";
import * as tstl from "../../../dist/index.js";

const ts: typeof TS = tsModule;

const plugin: tstl.Plugin = {
    beforeTransform(program: TS.Program, options: tstl.CompilerOptions, emitHost: tstl.EmitHost) {
        void program;
        void emitHost;

        // Modify settings
        options.outDir = "plugin/beforeTransform/outdir";
    },
};

export default plugin;
