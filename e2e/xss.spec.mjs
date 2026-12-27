import { expect, link, openPage, state, test, turistarWith } from './helpers.mjs';

const BAD = 'x"><img src=x onerror=window.__pwn=1>';
const injected = (page) => page.evaluate(() => document.querySelectorAll('img[src="x"]').length + (window.__pwn || 0));

/** Shows every part of the page that writes text of the work into it, and checks each one. */
async function lookEverywhere(page) {
  const check = async (what) => expect(await injected(page), what).toBe(0);
  /** Sends the event to each match a pointer can reach, found again every time because the page may redraw; `after` names the ones that injected something. */
  const each = async (selector, event) =>
    page.evaluate(
      ([sel, type]) => {
        const after = [];
        let i = 0;
        const all = () =>
          [...document.querySelectorAll(sel)].filter((el) => getComputedStyle(el).pointerEvents !== 'none');
        for (; i < all().length; i++) {
          all()[i].dispatchEvent(new MouseEvent(type, { bubbles: true }));
          if (document.querySelector('img[src="x"]')) after.push(`${type} ${sel} ${i}`);
        }
        return { reached: i, after };
      },
      [selector, event],
    );
  const lenses =
    (await state(page)).source === 'form'
      ? { arch: '#gNodes .n', plan: '#gNodes .n', flow: '#gFlow .fchip', system: '#gSystem .n' }
      : { system: '#gSystem .n' };
  for (const [lens, nodes] of Object.entries(lenses)) {
    await page.evaluate((k) => window.__planner.setLens(k), lens);
    await check(lens);
    const { reached, after } = await each(nodes, 'mouseover');
    expect(reached, nodes).toBeGreaterThan(0);
    expect(after).toEqual([]);
  }
  const { source, readOnly } = await state(page),
    editors = readOnly ? [] : source === 'form' ? ['[data-rqedit]'] : ['[data-decedit]', '[data-rqedit]'];
  for (const clicked of ['#gSystem .n', ...editors, ...(source === 'form' ? ['[data-toggle]'] : [])]) {
    const { reached, after } = await each(clicked, 'click');
    expect(reached, clicked).toBeGreaterThan(0);
    expect(after).toEqual([]);
  }
}

const MARKUP = {
  doc: turistarWith((d) => {
    Object.assign(d.project, { name: BAD, description: BAD });
    d.pieces.forEach((p) => Object.assign(p, { label: p.id + BAD, notes: BAD }));
    d.connections.forEach((c) => Object.assign(c, { label: BAD, via: BAD }));
    d.requirements.forEach((r) => {
      r.text += BAD;
      r.acceptance = BAD;
    });
    d.decisions.forEach((x) =>
      Object.assign(x, { question: BAD, reason: BAD, alternatives: [BAD], decidedBy: BAD, cost: BAD }),
    );
    d.flows.forEach((f) => {
      f.title = BAD;
      f.steps.forEach((s) => {
        s.checks = [BAD];
      });
    });
  }),
  config: JSON.stringify({
    name: BAD,
    description: BAD,
    db: 'custom',
    custom: { db: { name: BAD, docs: BAD } },
    decisions: { database: BAD },
    deferrals: { deploy: { reason: BAD, condition: BAD } },
    apps: [
      { id: 'a1', name: BAD, kind: 'web', eco: 'ts', framework: 'nextjs' },
      {
        id: 'a2',
        name: 'api',
        kind: 'api',
        eco: 'other',
        customEco: BAD,
        framework: 'custom',
        custom: { name: BAD, docs: BAD },
      },
    ],
    customRequirements: [{ id: 'r1', text: BAD, acceptance: BAD }],
  }),
};
const HOSTILE_IDS = {
  doc: turistarWith((d) => {
    d.pieces.push({ id: BAD, kind: 'external', tech: 'custom', custom: { name: 'Hostile' }, status: 'existing' });
  }),
  config: JSON.stringify({
    name: 'acme',
    apps: [{ id: 'a2', name: 'api', kind: 'api', eco: 'go', framework: 'gin' }],
    customRequirements: [{ id: BAD, text: 'Export reports' }],
  }),
};

for (const kind of ['doc', 'config'])
  for (const read of [false, true]) {
    const how = `${kind} link, ${read ? 'read-only' : 'editable'}`;
    test(`markup in texts stays text (${how})`, async ({ page }) => {
      await openPage(page, { hash: await link(kind, MARKUP[kind], read) });
      await expect.poll(async () => (await state(page)).name).toBe(BAD);
      await lookEverywhere(page);
    });
    test(`an id with markup is refused (${how})`, async ({ page }) => {
      await openPage(page, { hash: await link(kind, HOSTILE_IDS[kind], read) });
      await expect(page.locator('#toast')).toContainText('is not a valid id');
      expect(await injected(page)).toBe(0);
    });
  }
