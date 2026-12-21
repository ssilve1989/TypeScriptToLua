import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { runCli } from "./run";

const srcFilePath = path.resolve(__dirname, "errors", "error.ts");
const outFilePath = path.resolve(__dirname, "errors", "error.lua");
const errorMessage = "Unable to convert function with no 'this' parameter to function with 'this'.";

afterEach(() => {
    if (fs.existsSync(outFilePath)) fs.unlinkSync(outFilePath);
});

test("should report errors", async () => {
    const { exitCode, output } = await runCli([srcFilePath]);

    expect(output).toContain(errorMessage);
    expect(exitCode).toBe(2);
    expect(fs.existsSync(outFilePath)).toBe(true);
});

test("shouldn't emit files with --noEmitOnError", async () => {
    const { exitCode, output } = await runCli(["--noEmitOnError", srcFilePath]);

    expect(output).toContain(errorMessage);
    expect(exitCode).toBe(1);
    expect(fs.existsSync(outFilePath)).toBe(false);
});

test("should report tsconfig warnings and still compile", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tstl-test-"));
    try {
        fs.writeFileSync(path.join(dir, "main.ts"), "export const x = 1;");
        fs.writeFileSync(
            path.join(dir, "tsconfig.json"),
            JSON.stringify({ compilerOptions: { types: [] }, luaTarget: "5.3", files: ["main.ts"] })
        );

        const { exitCode, output } = await runCli(["-p", path.join(dir, "tsconfig.json")]);

        expect(output).toContain('TSTL options are moving to the "tstl" object');
        expect(exitCode).toBe(0);
        expect(fs.existsSync(path.join(dir, "main.lua"))).toBe(true);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
