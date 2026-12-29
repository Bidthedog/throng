/**
 * The demo workspace the home page's pictures show (`site/assets/shots/`): eight made-up projects in categories, one of
 * them with tabs of editors, previews and terminals, and prepared output for the terminals. Nothing here comes from a
 * real session: a published picture shows no real project, path, account or agent transcript.
 */
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Page } from '@playwright/test';

/** A fixed, neutral path: it shows in the title bar, the Projects pane and the terminals' titles. */
export const HOME_DEMO_ROOT = join(tmpdir(), 'acme');

const SPEC = `# Basket rewrite

Every basket total comes from **one pricing service**, so the page, the
receipt and the API always agree.

> [!note] Status
> The plan is approved. Steps 1 to 3 are built and waiting for review.

## Why now

The basket page adds up prices itself, and so does the receipt. They round
at different points, so a basket of three discounted items can differ from
its receipt by a penny.

## What changes

- The basket holds item ids and quantities, never prices
- \`PricingService\` works out the lines, the discount and the total
- The receipt prints what the service returned

\`\`\`mermaid
flowchart LR
  Basket --> Pricing[Pricing service]
  Pricing --> Page
  Pricing --> Receipt
  Pricing --> API
\`\`\`

## Tasks

- [x] Move the rounding rule into \`PricingService\`
- [x] Read the basket page's total from it
- [x] Print the receipt from the same result
- [ ] Remove the old totals helper
- [ ] Update the [API notes](./api.md)

## Limits

| Case | Limit |
|---|---|
| Lines in a basket | 200 |
| Price lookup | 50 ms |
| Discounts per line | 1 |

## Out of scope

Gift cards and store credit keep their own totals until the next release.
`;

const PRICING = `import type { Basket, PricedBasket } from './types';
import { discountFor } from './discounts';

/** Works out a basket's lines, discount and total. The only place that rounds. */
export class PricingService {
  constructor(private readonly prices: Map<string, number>) {}

  price(basket: Basket): PricedBasket {
    const lines = basket.items.map((item) => {
      const each = this.prices.get(item.id) ?? 0;
      const full = each * item.quantity;
      return { ...item, each, total: full - discountFor(item, full) };
    });
    const total = lines.reduce((sum, line) => sum + line.total, 0);
    return { lines, total: Math.round(total) };
  }
}
`;

const ESC = '\u001b';
const bold = (s: string): string => `${ESC}[1m${s}${ESC}[0m`;
const dim = (s: string): string => `${ESC}[2m${s}${ESC}[0m`;
const green = (s: string): string => `${ESC}[32m${s}${ESC}[0m`;
const red = (s: string): string => `${ESC}[31m${s}${ESC}[0m`;
const cyan = (s: string): string => `${ESC}[36m${s}${ESC}[0m`;

/** Prepared output standing in for an agent at work. */
const AGENT = [
  `${dim('>')} Work through the basket spec, one task at a time`,
  '',
  `${green('●')} ${bold('Read')}(specs/basket.md)`,
  dim('  └ 48 lines'),
  '',
  `${green('●')} ${bold('Update')}(src/pricing.ts)`,
  `  └ ${green('+18')} ${red('-4')}`,
  '',
  `${green('●')} ${bold('Update')}(src/receipt.ts)`,
  `  └ ${green('+6')} ${red('-21')}`,
  '',
  `${green('●')} ${bold('Bash')}(npm test)`,
  `  └ ${green('48 passed')}`,
  '',
  '● The first three tasks are done. The page and the receipt now',
  '  print the same total, and a test covers the penny case.',
  '',
  '  Ready for you to review before I remove the old helper.',
  '',
  dim('─'.repeat(60)),
  '> ',
].join('\n');

/** Prepared output standing in for a build that watches for changes. */
const BUILD = [
  '',
  '> storefront@2.3.0 build',
  '> vite build --watch',
  '',
  `${cyan('vite')} ${green('building for production...')}`,
  `${green('✓')} 214 modules transformed.`,
  `${dim('dist/')}index.html                  ${dim('0.62 kB')}`,
  `${dim('dist/assets/')}${cyan('basket-Cq81xT.js')}     ${dim(' 41.30 kB')}`,
  `${dim('dist/assets/')}${cyan('checkout-Bk20aP.js')}   ${dim(' 58.12 kB')}`,
  `${dim('dist/assets/')}${cyan('index-Dw93mZ.js')}      ${dim('143.87 kB')}`,
  green('✓ built in 1.84s'),
  '',
  ` ${green('✓')} src/pricing.test.ts ${dim('(18 tests)')}`,
  ` ${green('✓')} src/discounts.test.ts ${dim('(11 tests)')}`,
  ` ${green('✓')} src/receipt.test.ts ${dim('(9 tests)')}`,
  ` ${green('✓')} src/basket.test.ts ${dim('(10 tests)')}`,
  '',
  ` ${bold('Tests')}  ${green('48 passed')} ${dim('(48)')}`,
  '',
  dim('watching for file changes...'),
  '',
].join('\n');

/** A program that draws its prepared output, titles its terminal, and stays in the foreground until the picture is taken. */
const program = (name: string, output: string, windowTitle: string | null, clear: boolean): string =>
  [
    '#!/usr/bin/env node',
    // The name its terminal's title gives it, in place of `node` and this script's path.
    `process.title = ${JSON.stringify(name)};`,
    `process.stdout.write(${JSON.stringify((clear ? `${ESC}[2J${ESC}[3J${ESC}[H` : '') + (windowTitle === null ? '' : `${ESC}]0;${windowTitle}\u0007`) + output)});`,
    'setInterval(() => undefined, 1000);',
    '',
  ].join('\n');

/** Name, colour and category of each project. The first is the one the pictures open. */
export const HOME_PROJECTS = [
  { name: 'storefront', colour: '#4f9cf9', category: null },
  { name: 'payments-api', colour: '#a371f7', category: 'Services' },
  { name: 'search-index', colour: '#e5534b', category: 'Services' },
  { name: 'mailer', colour: '#8b949e', category: 'Services' },
  { name: 'handbook', colour: '#2ea8d5', category: 'Docs' },
  { name: 'design-tokens', colour: '#3fb950', category: 'Docs' },
  { name: 'terraform', colour: '#f2a93b', category: 'Infrastructure' },
  { name: 'dashboards', colour: '#2bb3a3', category: 'Infrastructure' },
] as const;

export function writeHomeDemo(): void {
  rmSync(HOME_DEMO_ROOT, { recursive: true, force: true });
  const store = 'storefront';
  const files: Record<string, string> = {
    [`${store}/specs/basket.md`]: SPEC,
    [`${store}/specs/api.md`]: '# API notes\n\nThe basket endpoint returns the priced basket.\n',
    [`${store}/src/pricing.ts`]: PRICING,
    [`${store}/src/basket.ts`]: "export const emptyBasket = { items: [] };\n",
    [`${store}/src/discounts.ts`]: 'export const discountFor = () => 0;\n',
    [`${store}/src/receipt.ts`]: 'export const receipt = () => undefined;\n',
    [`${store}/src/types.ts`]: 'export interface Basket { items: { id: string; quantity: number }[] }\n',
    [`${store}/data/prices.csv`]: 'id,name,price\nw-001,Sprocket,499\n',
    [`${store}/public/index.html`]: '<!doctype html><title>Acme</title>\n',
    [`${store}/package.json`]: '{ "name": "storefront", "version": "2.3.0" }\n',
    [`${store}/README.md`]: '# storefront\n',
    [`${store}/CHANGELOG.md`]: '# Changelog\n',
    // Neither the prompt nor the title the shell gave its terminal names a user or machine, and the prepared programs
    // come before any real one of the same name.
    '.demo/shell': `PS1='\\W \\$ '; PATH=${HOME_DEMO_ROOT}/.demo/bin:$PATH; PROMPT_COMMAND=; printf '\\e]0;\\a'; clear\n`,
    '.demo/bin/claude': program('claude', AGENT, 'Basket rewrite', true),
    '.demo/bin/npm': program('npm run build -- --watch', BUILD, null, false),
  };
  for (const { name } of HOME_PROJECTS.slice(1)) files[`${name}/README.md`] = `# ${name}\n`;
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(HOME_DEMO_ROOT, path)), { recursive: true });
    writeFileSync(join(HOME_DEMO_ROOT, path), text);
  }
  for (const name of ['claude', 'npm']) chmodSync(join(HOME_DEMO_ROOT, '.demo', 'bin', name), 0o755);
}

export interface HomeDemo {
  /** Project ids by name. */
  projects: Record<string, string>;
}

/** The projects, their categories and layouts, saved through the same calls the app makes. */
export async function seedHomeDemo(win: Page): Promise<HomeDemo> {
  return win.evaluate(
    async ({ base, list }) => {
      const invoke = async <T>(method: string, params: unknown): Promise<T> => {
        const answer = await window.throng!.invoke(method, params);
        if (!answer.ok) throw new Error(`${method}: ${JSON.stringify(answer.error)}`);
        return answer.result as T;
      };
      const projects: Record<string, string> = {};
      const categories: Record<string, string> = {};
      const ids: string[] = [];
      for (const { name, colour, category } of list) {
        const made = await invoke<{ project: { id: string } }>('projects.create', { name, colour, rootFolder: `${base}/${name}` });
        const id = made.project.id;
        projects[name] = id;
        ids.push(id);
        if (category === null) continue;
        categories[category] ??= (await invoke<{ category: { id: string } }>('projects.categories.create', { name: category })).category.id;
        await invoke('projects.move', { id, categoryId: categories[category], orderedIds: ids });
      }

      const main = projects['storefront']!;
      type Node = Record<string, unknown>;
      const panel = (project: string, id: string, kind: string, config: unknown): Node => ({
        type: 'panel', id, originProjectId: project, title: id, kind, config,
      });
      const split = (orientation: 'row' | 'column', sizes: number[], children: Node[]): Node => ({ type: 'split', orientation, sizes, children });
      const shell = (project: string, id: string): Node => panel(project, id, 'terminal', { flavourId: 'bash', flavourLabel: 'Bash' });
      const editor = (id: string, file: string): Node => panel(main, id, 'editor', { filePath: `${base}/storefront/${file}` });
      const preview = (id: string, file: string): Node => panel(main, id, 'preview', { filePath: `${base}/storefront/${file}` });
      const save = (project: string, tabs: { id: string; title: string; root: Node }[]): Promise<unknown> =>
        invoke('workspace.save', { projectId: project, layout: { projectId: project, schemaVersion: 3, activeTabId: tabs[0]!.id, tabs } });

      await save(main, [
        {
          id: 'home-hero',
          title: 'Basket rewrite',
          root: split('row', [0.44, 0.56], [
            split('column', [0.48, 0.52], [editor('hero-spec', 'specs/basket.md'), shell(main, 'hero-agent')]),
            split('column', [0.6, 0.4], [
              preview('hero-preview', 'specs/basket.md'),
              split('row', [0.6, 0.4], [editor('hero-code', 'src/pricing.ts'), shell(main, 'hero-shell')]),
            ]),
          ]),
        },
        { id: 'home-terminals', title: 'Build', root: split('row', [0.5, 0.5], [shell(main, 'term-agent'), shell(main, 'term-build')]) },
        { id: 'home-editor', title: 'Spec review', root: split('row', [0.5, 0.5], [editor('edit-spec', 'specs/basket.md'), preview('edit-preview', 'specs/basket.md')]) },
      ]);
      for (const name of ['payments-api', 'handbook']) {
        const id = projects[name]!;
        await save(id, [{ id: `tab-${name}`, title: 'Work', root: shell(id, `bell-${name}`) }]);
      }
      return { projects };
    },
    { base: HOME_DEMO_ROOT.replace(/\\/g, '/'), list: HOME_PROJECTS.map((p) => ({ ...p })) },
  );
}
