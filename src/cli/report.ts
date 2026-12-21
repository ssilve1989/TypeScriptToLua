import * as ts from "../ts";

export const prepareDiagnosticForFormatting = (diagnostic: ts.Diagnostic): ts.Diagnostic =>
    diagnostic.source === "typescript-to-lua"
        ? { ...diagnostic, source: "TSTL", code: "" as unknown as number }
        : diagnostic;

export function createDiagnosticReporter(pretty: boolean, system = ts.sys): ts.DiagnosticReporter {
    const formatHost: ts.FormatDiagnosticsHost = {
        getCurrentDirectory: () => system.getCurrentDirectory(),
        getCanonicalFileName: fileName => (system.useCaseSensitiveFileNames ? fileName : fileName.toLowerCase()),
        getNewLine: () => system.newLine,
    };
    const formatter = pretty ? ts.formatDiagnosticsWithColorAndContext : ts.formatDiagnostics;
    return diagnostic => {
        system.write(formatter([prepareDiagnosticForFormatting(diagnostic)], formatHost));
    };
}
