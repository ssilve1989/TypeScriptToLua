// dist/ts.js re-exports typescript/ast, which Node cannot expose as named exports.
import type * as TS from "../../../dist/ts.js";
import tsModule from "../../../dist/ts.js";
import * as tstl from "../../../dist/index.js";

const ts: typeof TS = tsModule;

const plugin: tstl.Plugin = {
    afterEmit(program: TS.Program, options: tstl.CompilerOptions, emitHost: tstl.EmitHost, result: tstl.EmitFile[]) {
        void program;
        void options;
        void emitHost;
        void result;

        const diagnostic = {
            category: ts.DiagnosticCategory.Message,
            messageText: "After emit diagnostic message!",
            code: 1234,
            file: program.getSourceFiles()[0],
            start: undefined,
            length: undefined,
        } satisfies TS.Diagnostic;
        return [diagnostic];
    },
};

export default plugin;
