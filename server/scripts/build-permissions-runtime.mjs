#!/usr/bin/env node

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, '../..');
const compilerOutputFileNames = [
  'permissions.js',
  'permissions.js.map',
  'permissions.d.ts',
  'permissions.d.ts.map',
];

const parseArguments = (args) => {
  const options = {
    check: false,
    source: path.join(repositoryRoot, 'shared/constants/permissions.ts'),
    outDir: path.join(repositoryRoot, 'shared/constants'),
  };

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--check') {
      options.check = true;
      continue;
    }

    if (argument === '--source' || argument === '--out-dir') {
      const value = args[index + 1];
      if (!value) {
        throw new Error(`${argument} 缺少路径参数`);
      }
      const resolvedValue = path.resolve(process.cwd(), value);
      if (argument === '--source') {
        options.source = resolvedValue;
      } else {
        options.outDir = resolvedValue;
      }
      index += 1;
      continue;
    }

    throw new Error(`未知参数: ${argument}`);
  }

  return options;
};

const formatDiagnostic = (diagnostic) => {
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
  if (!diagnostic.file || diagnostic.start === undefined) {
    return message;
  }

  const position = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
  return `${diagnostic.file.fileName}:${position.line + 1}:${position.character + 1} ${message}`;
};

const compilePermissionSource = (source, outDir) => {
  if (path.basename(source) !== 'permissions.ts') {
    throw new Error(`权限源文件必须命名为 permissions.ts: ${source}`);
  }
  if (!existsSync(source)) {
    throw new Error(`权限源文件不存在: ${source}`);
  }

  const compilerOptions = {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    strict: true,
    esModuleInterop: true,
    skipLibCheck: true,
    declaration: true,
    declarationMap: true,
    sourceMap: true,
    noEmitOnError: true,
    newLine: ts.NewLineKind.LineFeed,
    rootDir: path.dirname(source),
    outDir,
  };
  const generatedFiles = new Map();
  const host = ts.createCompilerHost(compilerOptions);
  host.writeFile = (filename, content) => {
    generatedFiles.set(path.basename(filename), content);
  };

  const advanceDeliverySource = path.join(path.dirname(source), 'advance-delivery.ts');
  const includeAdvanceDelivery = existsSync(advanceDeliverySource);
  const sources = includeAdvanceDelivery ? [source, advanceDeliverySource] : [source];
  const salesOrderTypesSource = path.join(path.dirname(source), 'sales-order-types.ts');
  const includeSalesOrderTypes = existsSync(salesOrderTypesSource);
  if (includeSalesOrderTypes) sources.push(salesOrderTypesSource);
  const program = ts.createProgram(sources, compilerOptions, host);
  const emitResult = program.emit();
  const diagnostics = [...ts.getPreEmitDiagnostics(program), ...emitResult.diagnostics].filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
  );
  if (diagnostics.length > 0) {
    throw new Error(`权限源编译失败:\n${diagnostics.map(formatDiagnostic).join('\n')}`);
  }

  const expectedOutputs = includeAdvanceDelivery
    ? [...compilerOutputFileNames, 'advance-delivery.js', 'advance-delivery.d.ts']
    : compilerOutputFileNames;
  const missingOutputs = expectedOutputs.filter(
    (filename) => !generatedFiles.has(filename),
  );
  if (missingOutputs.length > 0) {
    throw new Error(`权限源编译未生成预期文件: ${missingOutputs.join(', ')}`);
  }

  const declaration = generatedFiles
    .get('permissions.d.ts')
    .replace('permissions.d.ts.map', 'permissions.types.d.ts.map');
  const declarationMap = JSON.parse(generatedFiles.get('permissions.d.ts.map'));
  generatedFiles.set('permissions.types.d.ts', declaration);
  generatedFiles.set(
    'permissions.types.d.ts.map',
    JSON.stringify({ ...declarationMap, file: 'permissions.types.d.ts' }),
  );

  if (includeAdvanceDelivery) {
    for (const extension of ['js', 'd.ts']) {
      const filename = `advance-delivery.${extension}`;
      const content = generatedFiles.get(filename).replace(/\/\/# sourceMappingURL=.*\n?$/, '');
      generatedFiles.set(`advance-delivery.runtime.${extension}`, content);
      generatedFiles.delete(filename);
      generatedFiles.delete(`${filename}.map`);
    }
  }

  if (includeSalesOrderTypes) {
    for (const extension of ['js', 'd.ts']) {
      const filename = `sales-order-types.${extension}`;
      const content = generatedFiles.get(filename).replace(/\/\/# sourceMappingURL=.*\n?$/, '');
      generatedFiles.set(`sales-order-types.runtime.${extension}`, content);
      generatedFiles.delete(filename);
      generatedFiles.delete(`${filename}.map`);
    }
  }

  // 服务端的 rootDir 限于 src，共享契约沿用独立运行产物及声明的方式。
  if (source === path.join(repositoryRoot, 'shared/constants/permissions.ts')) {
    const contractsDirectory = path.join(repositoryRoot, 'shared/contracts');
    const contractSources = ['stocktake', 'user-preferences', 'client-diagnostics'];
    const contractOptions = { ...compilerOptions, declarationMap: false, sourceMap: false, resolveJsonModule: true, rootDir: contractsDirectory };
    const contractHost = ts.createCompilerHost(contractOptions);
    contractHost.writeFile = (filename, content) => {
      // JSON schema 仍是手写源文件，仅收集契约的 JavaScript 与声明产物。
      const output = /^(stocktake|user-preferences|client-diagnostics)\.(js|d\.ts)$/.exec(path.basename(filename));
      if (output) generatedFiles.set(`../contracts/${output[1]}.runtime.${output[2]}`, content);
    };
    const contractProgram = ts.createProgram(contractSources.map((name) => path.join(contractsDirectory, `${name}.ts`)), contractOptions, contractHost);
    const contractResult = contractProgram.emit();
    const errors = [...ts.getPreEmitDiagnostics(contractProgram), ...contractResult.diagnostics].filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error);
    if (errors.length) throw new Error(`盘点共享契约编译失败:\n${errors.map(formatDiagnostic).join('\n')}`);

    // 历史 runtime 家族保留原文件名、映射和兼容入口，只补可重建与漂移校验。
    const runtimeSource = path.join(contractsDirectory, 'runtime.ts');
    const runtimeOutputNames = ['runtime.js', 'runtime.js.map', 'runtime.d.ts', 'runtime.d.ts.map'];
    const runtimeArtifactNames = runtimeOutputNames.flatMap((filename) => [
      filename,
      filename.replace(/^runtime\./, 'runtime.runtime.'),
    ]);
    const runtimeArtifactDirectories = [contractsDirectory, path.resolve(outDir, '../contracts')];
    const includeRuntime = existsSync(runtimeSource) || runtimeArtifactDirectories.some(
      (directory) => runtimeArtifactNames.some((filename) => existsSync(path.join(directory, filename))),
    );
    if (includeRuntime) {
      // 固定编译的逻辑目录，让自定义输出目录也保留既有相对 source map 路径。
      const runtimeOptions = { ...compilerOptions, rootDir: contractsDirectory, outDir: contractsDirectory };
      const runtimeFiles = new Map();
      const runtimeHost = ts.createCompilerHost(runtimeOptions);
      runtimeHost.writeFile = (filename, content) => runtimeFiles.set(path.basename(filename), content);
      const runtimeProgram = ts.createProgram([runtimeSource], runtimeOptions, runtimeHost);
      const runtimeResult = runtimeProgram.emit();
      const runtimeErrors = [...ts.getPreEmitDiagnostics(runtimeProgram), ...runtimeResult.diagnostics].filter(
        (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
      );
      if (runtimeErrors.length > 0) {
        throw new Error(`历史 runtime 共享契约编译失败:\n${runtimeErrors.map(formatDiagnostic).join('\n')}`);
      }
      const missingRuntimeOutputs = runtimeOutputNames.filter((filename) => !runtimeFiles.has(filename));
      if (missingRuntimeOutputs.length > 0) {
        throw new Error(`历史 runtime 共享契约编译未生成预期文件: ${missingRuntimeOutputs.join(', ')}`);
      }
      for (const filename of runtimeOutputNames) {
        const content = runtimeFiles.get(filename);
        generatedFiles.set(`../contracts/${filename}`, content);
        generatedFiles.set(`../contracts/${filename.replace(/^runtime\./, 'runtime.runtime.')}`, content);
      }
    }
  }

  return generatedFiles;
};

const main = () => {
  const options = parseArguments(process.argv.slice(2));
  const generatedFiles = compilePermissionSource(options.source, options.outDir);
  const generatedFileNames = [...generatedFiles.keys()];

  if (options.check) {
    const staleFiles = generatedFileNames.filter((filename) => {
      const outputPath = path.join(options.outDir, filename);
      return (
        !existsSync(outputPath) ||
        readFileSync(outputPath, 'utf8') !== generatedFiles.get(filename)
      );
    });

    if (staleFiles.length > 0) {
      console.error(
        `共享常量生成产物存在漂移或不同步: ${staleFiles.join(', ')}。请运行 npm run build:permissions。`,
      );
      process.exitCode = 1;
      return;
    }

    console.log('共享常量生成产物与 TypeScript 源一致。');
    return;
  }

  mkdirSync(options.outDir, { recursive: true });
  for (const filename of generatedFileNames) {
    writeFileSync(path.join(options.outDir, filename), generatedFiles.get(filename), 'utf8');
  }
  console.log(`已从 ${options.source} 及同目录共享常量生成 ${generatedFileNames.length} 个运行产物。`);
};

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
