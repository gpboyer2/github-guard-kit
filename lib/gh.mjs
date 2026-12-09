/**
 * GitHub CLI 封装：所有 gh api 调用只从这里走，避免各脚本各拼一套参数。
 */
import { execFileSync } from 'node:child_process';

const run = (args, input) => execFileSync('gh', args, { encoding: 'utf8', ...(input ? { input } : {}) });

export const gh = (...args) => run(args);
export const ghJson = (path) => JSON.parse(run(['api', path]));
export const ghPost = (path, body) => run(['api', '-X', 'POST', path, '--input', '-'], JSON.stringify(body));
export const ghPut = (path, body) => run(['api', '-X', 'PUT', path, '--input', '-'], JSON.stringify(body));
export const ghPutField = (path, field, value) => run(['api', '-X', 'PUT', path, '-f', `${field}=${value}`]);
