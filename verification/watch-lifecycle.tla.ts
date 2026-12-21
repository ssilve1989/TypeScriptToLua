// Formal model of watch mode build/debounce/close lifecycle in src/cli/watch.ts

type WatchState = "idle" | "building" | "pendingRebuild" | "closed";

let state: WatchState = "building";
let hasCurrentProgram = false;
let hasDebounceTimer = false;
let activeWatchers = 0;
let pendingFileChange = false;

export const fileChange = () => {
    if (state === "closed") return;
    pendingFileChange = true;
    if (state === "building" || state === "pendingRebuild") {
        state = "pendingRebuild";
        return;
    }
    hasDebounceTimer = true;
};

export const timerFire = () => {
    if (!hasDebounceTimer) return;
    hasDebounceTimer = false;
    if (state === "idle") {
        state = "building";
        hasCurrentProgram = false;
        pendingFileChange = false;
    } else if (state === "building") {
        state = "pendingRebuild";
    }
};

export const buildStepUpdateDirsAndCreateProgram = (dirCount: 1 | 2) => {
    if (state !== "building" && state !== "pendingRebuild") return;
    if (hasCurrentProgram) return;
    activeWatchers = dirCount;
    hasCurrentProgram = true;
};

export const finishBuild = () => {
    if (state === "pendingRebuild") {
        state = "building";
        hasCurrentProgram = false;
        pendingFileChange = false;
    } else if (state === "building") {
        state = "idle";
    }
};

export const close = () => {
    if (state === "closed") return;
    state = "closed";
    hasDebounceTimer = false;
    activeWatchers = 0;
    hasCurrentProgram = false;
    pendingFileChange = false;
};

export const closedHasNoResources = () =>
    state !== "closed" || (!hasCurrentProgram && !hasDebounceTimer && activeWatchers === 0);

export const noDuplicateTimerWhilePending = () => state !== "pendingRebuild" || !hasDebounceTimer;

export const validWatcherCount = () => activeWatchers >= 0 && activeWatchers <= 2;

export const noTimerWhenClosed = () => state !== "closed" || !hasDebounceTimer;
