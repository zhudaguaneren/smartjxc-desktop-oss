import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { verifyLocalNativeBuild } from "./standalone-electron-native-artifact.mjs";

const root = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);

export async function loadFrozenStandaloneSqliteDriver(artifact) {
  const runtime = await verifyLocalNativeBuild(artifact);
  const driver = require(runtime.sqliteEntry);
  assert.ok(Object.hasOwn(require.cache, runtime.nativePath));
  return driver;
}

/** 本机源码入口显式提供库、配置和原生候选，兼容可信进程交接。 */
export async function launchStandaloneSqliteApi({
  mode,
  filename,
  configurationDirectory,
  artifact,
  runtimeRoot = root,
  restoreVerificationJournal,
}) {
  if (
    !["create", "open"].includes(mode) ||
    ![filename, configurationDirectory, runtimeRoot].every(
      (value) => typeof value === "string" && path.isAbsolute(value),
    )
  ) {
    throw new Error("SQLite 启动要求 create/open、文件库和配置目录的绝对路径");
  }
  const driver = await loadFrozenStandaloneSqliteDriver(artifact);
  const serverDirectory = path.join(runtimeRoot, "server");
  const { startStandaloneSqliteApi } = require(
    path.join(serverDirectory, "dist", "standaloneSqliteApi.js"),
  );
  await startStandaloneSqliteApi({
    filename,
    configurationDirectory,
    migrationsDirectory: path.join(serverDirectory, "sqlite-migrations"),
    driver,
    mode,
    restoreVerificationJournal,
  });
}

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 3)
      throw new Error(
        "用法 npm --prefix server start -- create|open <SQLite 文件绝对路径> <配置目录绝对路径>",
      );
    const [mode, filename, configurationDirectory] = args;
    await launchStandaloneSqliteApi({
      mode,
      filename,
      configurationDirectory,
      artifact: process.env.SMARTJXC_SQLITE_NATIVE_ARTIFACT,
    });
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "SQLite API 初始化失败",
    );
    process.exitCode = 1;
  }
}
