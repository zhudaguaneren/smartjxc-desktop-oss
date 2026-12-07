import http from 'node:http';
import bodyParser from 'body-parser';
import type { Express, Request } from 'express';
import { ApplicationLifecycle } from './applicationLifecycle';
import { createApiJsonParser } from '../middleware/apiJsonParser';
import {
  OwnedParserIncomingMessage,
  withBodyParserWorkOwner,
  type BodyParserWorkOwner,
} from '../middleware/bodyParserWorkOwner';

export type StandaloneHttpRuntimeDependencies = {
  timeoutMs?: number;
  stopScheduledWork(): Promise<void>;
  closeDatabase(): Promise<void>;
  report(event: string, detail?: Record<string, unknown>): void;
  /** 同一可信parser账本的owner与idle必须配对；不能接renderer/环境提供的函数。 */
  parserWorkOwner: BodyParserWorkOwner;
  waitForParserWork(): Promise<void>;
  /** 已安装完整派发与文件观察器时，等待该中断请求的独立账本。 */
  waitForAbortedRequestWork?(request: Request): Promise<void>;
};

/** 只组合已实现组件，不监听端口、不加载模型、不改app挂载顺序。 */
export const createStandaloneHttpRuntime = (
  app: Express,
  dependencies: StandaloneHttpRuntimeDependencies,
) => {
  const owner = dependencies.parserWorkOwner;
  const waitForParserWork = dependencies.waitForParserWork;
  if (typeof owner !== 'function' || typeof waitForParserWork !== 'function')
    throw new TypeError('HTTP运行时要求配对的可信解析工作owner');
  const server = http.createServer({ IncomingMessage: OwnedParserIncomingMessage }, app);
  const lifecycle = new ApplicationLifecycle({
    server,
    timeoutMs: dependencies.timeoutMs,
    stopScheduledWork: () => dependencies.stopScheduledWork(),
    requireScheduledWorkCompletion: true,
    closeDatabase: () => dependencies.closeDatabase(),
    report: (event, detail) => dependencies.report(event, detail),
    waitForAdditionalHttpWork: () => Reflect.apply(waitForParserWork, dependencies, []),
    ...(dependencies.waitForAbortedRequestWork
      ? {
          waitForAbortedRequestWork: (req: Request) => dependencies.waitForAbortedRequestWork!(req),
        }
      : {}),
  });
  return Object.freeze({
    server,
    lifecycle,
    apiJsonParser: createApiJsonParser(owner),
    urlencodedParser: withBodyParserWorkOwner(
      bodyParser.urlencoded({ extended: true, limit: '2mb' }),
      owner,
    ),
  });
};
