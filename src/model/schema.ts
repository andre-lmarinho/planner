import {
  APP_ROLES,
  CONNECTION_KINDS,
  ECOS,
  OUTCOMES,
  PIECE_KINDS,
  PRIORITIES,
  SIDES,
  STATUSES,
} from '../catalog/vocabulary.ts';
import { Checker, show } from '../shared/checker.ts';

/**
 * Throws, naming the field and where it is, when `d` is not an architecture document. Unknown references and
 * duplicate ids pass: the rules report them as issues on the map.
 */
export function checkDocument(d: unknown): void {
  const c = new Checker();
  if (!c.object('document', d)) return c.fail();
  if (d.schemaVersion !== 1) c.add('schemaVersion', `${show(d.schemaVersion)} is not supported (1)`);
  if (c.object('strategies', d.strategies, false)) {
    for (const [k, v] of Object.entries(d.strategies))
      if (typeof v !== 'string' && c.object(`strategies.${k}`, v)) c.fields(`strategies.${k}`, v);
  }
  if (c.object('project', d.project)) {
    const p = d.project;
    c.id('project.id', p.id);
    c.text('project.name', p.name, { required: true, nonEmpty: true });
    c.oneOf('project.mode', p.mode, ['new', 'existing']);
    c.text('project.description', p.description);
    c.text('project.repository', p.repository);
  }
  c.each('pieces', d.pieces, (w, p) => {
    c.id(`${w}.id`, p.id);
    c.oneOf(`${w}.kind`, p.kind, PIECE_KINDS);
    c.text(`${w}.tech`, p.tech, { required: true, nonEmpty: true });
    c.oneOf(`${w}.status`, p.status, STATUSES);
    if (c.object(`${w}.custom`, p.custom, false)) {
      c.text(`${w}.custom.name`, p.custom.name, { required: true });
      c.text(`${w}.custom.docs`, p.custom.docs);
    }
    c.text(`${w}.label`, p.label);
    c.id(`${w}.partOf`, p.partOf, false);
    if (c.object(`${w}.app`, p.app, false)) {
      c.oneOf(`${w}.app.role`, p.app.role, APP_ROLES);
      c.oneOf(`${w}.app.eco`, p.app.eco, ECOS);
      c.text(`${w}.app.path`, p.app.path);
    }
    if (c.object(`${w}.settings`, p.settings, false)) c.fields(`${w}.settings`, p.settings);
    c.texts(`${w}.provides`, p.provides);
    c.text(`${w}.notes`, p.notes);
  });
  c.each('connections', d.connections, (w, x) => {
    c.id(`${w}.id`, x.id);
    c.id(`${w}.from`, x.from);
    c.id(`${w}.to`, x.to);
    c.oneOf(`${w}.kind`, x.kind, CONNECTION_KINDS);
    c.oneOf(`${w}.status`, x.status, STATUSES);
    c.text(`${w}.via`, x.via);
    c.oneOf(`${w}.side`, x.side, SIDES, false);
    c.text(`${w}.label`, x.label);
  });
  c.each('requirements', d.requirements, (w, r) => {
    c.id(`${w}.id`, r.id);
    c.text(`${w}.text`, r.text, { required: true, nonEmpty: true });
    c.oneOf(`${w}.source`, r.source, ['catalog', 'free']);
    c.text(`${w}.catalogId`, r.catalogId);
    c.oneOf(`${w}.priority`, r.priority, PRIORITIES);
    c.text(`${w}.acceptance`, r.acceptance, { required: true });
    c.texts(`${w}.needs`, r.needs);
    c.ids(`${w}.pieces`, r.pieces);
  });
  c.each('decisions', d.decisions, (w, x) => {
    c.id(`${w}.id`, x.id);
    if (c.object(`${w}.subject`, x.subject)) c.ids(`${w}.subject.pieces`, x.subject.pieces, true);
    c.text(`${w}.question`, x.question, { required: true, nonEmpty: true });
    c.text(`${w}.reason`, x.reason, { required: true });
    c.oneOf(`${w}.outcome`, x.outcome, OUTCOMES);
    c.text(`${w}.condition`, x.condition);
    c.ids(`${w}.requirements`, x.requirements);
    c.texts(`${w}.alternatives`, x.alternatives);
    c.text(`${w}.decidedBy`, x.decidedBy);
    c.text(`${w}.decidedOn`, x.decidedOn);
    c.text(`${w}.cost`, x.cost);
  });
  c.each('flows', d.flows, (w, f) => {
    c.id(`${w}.id`, f.id);
    c.text(`${w}.title`, f.title, { required: true, nonEmpty: true });
    c.each(
      `${w}.steps`,
      f.steps,
      (sw, s) => {
        c.id(`${sw}.piece`, s.piece);
        c.oneOf(`${sw}.side`, s.side, SIDES, false);
        c.text(`${sw}.via`, s.via);
        c.texts(`${sw}.checks`, s.checks);
      },
      true,
    );
  });
  c.fail();
}
