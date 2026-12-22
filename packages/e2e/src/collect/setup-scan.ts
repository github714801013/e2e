import { readFile } from 'node:fs/promises';
import path from 'node:path';

export interface SetupScan {
  /** 声明了 test.setup( 的文件，保持输入顺序。 */
  readonly setupFiles: readonly string[];
  /** 文本中出现任一目标 session 引号写法的文件，是 setupFiles 的子集，保持输入顺序。 */
  readonly named: readonly string[];
}

/**
 * 扫描候选测试文件，找出可能声明 setup 的文件；同时按单引号、双引号与反引号
 * 写法匹配 session 名，供按需收集优先导入。读取失败的文件跳过。
 */
export async function scanSetupFiles(
  projectRoot: string,
  files: readonly string[],
  sessions: readonly string[],
): Promise<SetupScan> {
  if (sessions.length === 0 || files.length === 0) return { setupFiles: [], named: [] };
  const quoted = sessions.flatMap((session) => [`'${session}'`, `"${session}"`, `\`${session}\``]);
  const results: ({ setup: boolean; named: boolean } | undefined)[] = Array.from({ length: files.length });
  const next = { index: 0 };
  const workers = Array.from({ length: Math.min(32, files.length) }, async () => {
    for (;;) {
      const index = next.index;
      next.index += 1;
      const file = files[index];
      if (file === undefined) return;
      let content: string;
      try {
        content = await readFile(path.join(projectRoot, file), 'utf8');
      } catch {
        continue;
      }
      if (!content.includes('test.setup(')) continue;
      results[index] = { setup: true, named: quoted.some((needle) => content.includes(needle)) };
    }
  });
  await Promise.all(workers);
  const setupFiles: string[] = [];
  const named: string[] = [];
  for (let index = 0; index < files.length; index += 1) {
    const result = results[index];
    if (result === undefined) continue;
    setupFiles.push(files[index]!);
    if (result.named) named.push(files[index]!);
  }
  return { setupFiles, named };
}
