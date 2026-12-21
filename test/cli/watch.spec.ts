import * as fs from "fs-extra";
import * as os from "os";
import * as path from "path";
import { forkCli } from "./run";

let testsCleanup: Array<() => void> = [];
afterEach(() => {
    testsCleanup.forEach(x => x());
    testsCleanup = [];
});

async function waitForFileExists(filePath: string): Promise<void> {
    return new Promise<void>(resolve => {
        const intervalTimerId = setInterval(() => {
            if (fs.existsSync(filePath)) {
                clearInterval(intervalTimerId);
                resolve();
            }
        }, 100);

        testsCleanup.push(() => clearInterval(intervalTimerId));
    });
}

function forkWatchProcess(args: string[]): void {
    const child = forkCli(["--watch", ...args]);
    testsCleanup.push(() => child.kill());
}

const watchedFile = path.join(__dirname, "./watch/watch.ts");
const watchedFileOut = watchedFile.replace(".ts", ".lua");

afterEach(() => fs.removeSync(watchedFileOut));

async function compileChangeAndCompare(filePath: string, content: string): Promise<void> {
    await waitForFileExists(watchedFileOut);
    const initialResultLua = fs.readFileSync(watchedFileOut, "utf8");

    fs.unlinkSync(watchedFileOut);

    const originalContent = fs.readFileSync(filePath, "utf8");
    fs.writeFileSync(filePath, content);
    testsCleanup.push(() => fs.writeFileSync(filePath, originalContent));

    await waitForFileExists(watchedFileOut);
    const updatedResultLua = fs.readFileSync(watchedFileOut, "utf8");

    expect(initialResultLua).not.toEqual(updatedResultLua);
}

test("should watch single file", async () => {
    forkWatchProcess([path.join(__dirname, "./watch/watch.ts")]);
    await compileChangeAndCompare(watchedFile, "const value = 1;");
});

test("should watch project", async () => {
    forkWatchProcess(["--project", path.join(__dirname, "./watch")]);
    await compileChangeAndCompare(watchedFile, "const value = 1;");
});

test("should watch config file", async () => {
    const configFilePath = path.join(__dirname, "./watch/tsconfig.json");
    forkWatchProcess(["--project", configFilePath]);
    await compileChangeAndCompare(configFilePath, '{ "tstl": { "luaTarget": "5.3" } }');
});

function createProject(files: Record<string, string>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tstl-watch-"));
    testsCleanup.push(() => fs.removeSync(dir));
    for (const [name, content] of Object.entries(files)) {
        fs.outputFileSync(path.join(dir, name), content);
    }
    return dir;
}

function startWatch(args: string[]): { builds: () => number; output: () => string; exited: () => boolean } {
    const child = forkCli(["--watch", ...args]);
    testsCleanup.push(() => child.kill());
    let output = "";
    let exited = false;
    child.stdout!.on("data", (data: Buffer) => (output += data.toString()));
    child.stderr!.on("data", (data: Buffer) => (output += data.toString()));
    child.on("exit", () => (exited = true));
    return {
        builds: () => output.split("Watching for file changes").length - 1,
        output: () => output,
        exited: () => exited,
    };
}

async function waitFor(condition: () => boolean): Promise<void> {
    while (!condition()) await new Promise(resolve => setTimeout(resolve, 100));
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test("does not rebuild when the build writes its own declaration files", async () => {
    const dir = createProject({
        "tsconfig.json": '{ "compilerOptions": { "declaration": true } }',
        "main.ts": "export const value = 1;",
    });
    const watch = startWatch(["--project", dir]);
    await waitFor(() => fs.existsSync(path.join(dir, "main.d.ts")) && watch.builds() > 0);
    await sleep(1500);
    expect(watch.builds()).toBe(1);
});

test("keeps watching after a build throws", async () => {
    const dir = createProject({
        "tsconfig.json": '{ "tstl": { "luaPlugins": [{ "name": "./plugin.js" }] } }',
        "plugin.js": 'module.exports = { beforeTransform() { throw new Error("plugin failure"); } };',
        "main.ts": "export const value = 1;",
    });
    const watch = startWatch(["--project", dir]);
    await waitFor(() => watch.output().includes("plugin failure") || watch.exited());
    await sleep(500);
    expect(watch.exited()).toBe(false);

    fs.writeFileSync(path.join(dir, "tsconfig.json"), "{}");
    await waitFor(() => fs.existsSync(path.join(dir, "main.lua")));
});

test("rebuilds when an extended config in another directory changes", async () => {
    const dir = createProject({
        "base/tsconfig.base.json": '{ "tstl": { "luaTarget": "5.4" } }',
        "project/tsconfig.json": '{ "extends": "../base/tsconfig.base.json" }',
        "project/main.ts": "export const value = 1;",
    });
    const watch = startWatch(["--project", path.join(dir, "project")]);
    await waitFor(() => watch.builds() > 0);

    fs.writeFileSync(path.join(dir, "base/tsconfig.base.json"), '{ "tstl": { "luaTarget": "5.3" } }');
    await waitFor(() => watch.builds() > 1);
});

test("builds new files in new subdirectories", async () => {
    const dir = createProject({
        "tsconfig.json": "{}",
        "main.ts": "export const value = 1;",
    });
    const watch = startWatch(["--project", dir]);
    await waitFor(() => watch.builds() > 0);

    fs.outputFileSync(path.join(dir, "sub/dir/added.ts"), "export const added = 2;");
    await waitFor(() => fs.existsSync(path.join(dir, "sub/dir/added.lua")));
});
