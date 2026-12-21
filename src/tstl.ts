#!/usr/bin/env node
import * as ts from "./ts";
import * as tstl from ".";
import { getHelpString, versionString } from "./cli/information";
import { locateConfigFile, parseConfigFileWithSystem } from "./cli/tsconfig";
import { startWatchProgram } from "./cli/watch";
import * as performance from "./measure-performance";

const shouldBePretty = ({ pretty }: tstl.CompilerOptions = {}) =>
    pretty !== undefined ? Boolean(pretty) : ts.sys.writeOutputIsTTY?.() ?? false;

let reportDiagnostic = tstl.createDiagnosticReporter(false);
function updateReportDiagnostic(options?: tstl.CompilerOptions): void {
    reportDiagnostic = tstl.createDiagnosticReporter(shouldBePretty(options));
}

function createWatchStatusReporter(options?: tstl.CompilerOptions): ts.WatchStatusReporter {
    const pretty = shouldBePretty(options);
    const reporter = tstl.createDiagnosticReporter(pretty);
    return diagnostic => reporter(diagnostic);
}

function executeCommandLine(args: string[]): void {
    if (args.length > 0 && args[0].startsWith("@")) {
        console.error("Response files (@file) are not supported.");
        return ts.sys.exit(ts.ExitStatus.DiagnosticsPresent_OutputsSkipped);
    }

    const commandLine = tstl.parseCommandLine(args);

    if (commandLine.options.build) {
        console.error("Option '--build' is not supported.");
        return ts.sys.exit(ts.ExitStatus.DiagnosticsPresent_OutputsSkipped);
    }

    if (commandLine.options.version) {
        console.log(versionString);
        return ts.sys.exit(ts.ExitStatus.Success);
    }

    if (commandLine.options.help) {
        console.log(versionString);
        console.log(getHelpString());
        return ts.sys.exit(ts.ExitStatus.Success);
    }

    if (commandLine.errors.length > 0) {
        commandLine.errors.forEach(reportDiagnostic);
        return ts.sys.exit(ts.ExitStatus.DiagnosticsPresent_OutputsSkipped);
    }

    const configFileName = locateConfigFile(commandLine);
    if (typeof configFileName === "object") {
        reportDiagnostic(configFileName);
        return ts.sys.exit(ts.ExitStatus.DiagnosticsPresent_OutputsSkipped);
    }

    const commandLineOptions = commandLine.options;
    if (configFileName) {
        if (commandLineOptions.watch) {
            updateReportDiagnostic(commandLineOptions);
            startWatchProgram({
                configFileName,
                options: commandLineOptions,
                reportDiagnostic,
                reportWatchStatus: createWatchStatusReporter(commandLineOptions),
                onPerformanceReport: reportPerformance,
            });
        } else {
            const configParseResult = parseConfigFileWithSystem(configFileName, commandLineOptions);
            updateReportDiagnostic(configParseResult.options);
            configParseResult.errors.forEach(reportDiagnostic);
            if (configParseResult.errors.some(d => d.category === ts.DiagnosticCategory.Error)) {
                return ts.sys.exit(ts.ExitStatus.DiagnosticsPresent_OutputsSkipped);
            }

            performCompilation(
                configParseResult.fileNames,
                configParseResult.projectReferences,
                configParseResult.options
            );
        }
    } else if (commandLineOptions.watch) {
        updateReportDiagnostic(commandLineOptions);
        startWatchProgram({
            rootFiles: commandLine.fileNames,
            options: commandLineOptions,
            reportDiagnostic,
            reportWatchStatus: createWatchStatusReporter(commandLineOptions),
            onPerformanceReport: reportPerformance,
        });
    } else {
        updateReportDiagnostic(commandLineOptions);
        performCompilation(commandLine.fileNames, commandLine.projectReferences, commandLineOptions);
    }
}

function performCompilation(
    rootNames: string[],
    projectReferences: readonly ts.ProjectReference[] | undefined,
    options: tstl.CompilerOptions
): void {
    if (options.measurePerformance) performance.enableMeasurement();

    performance.startSection("createProgram");

    const program = ts.createProgram(rootNames, options, { projectReferences });
    try {
        const preEmitDiagnostics = ts.getPreEmitDiagnostics(program);

        performance.endSection("createProgram");

        const { diagnostics: transpileDiagnostics, emitSkipped } = new tstl.Transpiler().emit({ program });

        const diagnostics = ts.sortAndDeduplicateDiagnostics([...preEmitDiagnostics, ...transpileDiagnostics]);
        diagnostics.forEach(reportDiagnostic);

        if (options.measurePerformance) reportPerformance();

        const exitCode =
            diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length === 0
                ? ts.ExitStatus.Success
                : emitSkipped
                ? ts.ExitStatus.DiagnosticsPresent_OutputsSkipped
                : ts.ExitStatus.DiagnosticsPresent_OutputsGenerated;

        ts.disposeProgram(program);
        ts.closeSharedApi();
        return ts.sys.exit(exitCode);
    } finally {
        ts.disposeProgram(program);
    }
}

function reportPerformance() {
    if (performance.isMeasurementEnabled()) {
        console.log("Performance measurements: ");
        performance.forEachMeasure((name, duration) => {
            console.log(`  ${name}: ${duration.toFixed(2)}ms`);
        });
        console.log(`Total: ${performance.getTotalDuration().toFixed(2)}ms`);
        performance.disableMeasurement();
    }
}

function checkNodeVersion(): void {
    const major = Number(process.version.slice(1).split(".")[0]);
    if (major < 26) {
        console.error(`TypeScriptToLua requires Node.js >=26.0.0, the current version is ${process.version}`);
        process.exit(1);
    }
}

checkNodeVersion();

// Blocking writes stop process.exit from dropping piped output on macOS and Windows.
for (const stream of [process.stdout, process.stderr]) {
    (stream as any)._handle?.setBlocking?.(true);
}

executeCommandLine(ts.sys.args);
