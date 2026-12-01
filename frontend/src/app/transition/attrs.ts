export const ATTR = {
  view: 'data-cal-view',
  toolbar: 'data-cal-toolbar',
  grid: 'data-cal-grid',
  ready: 'data-cal-ready',
  gutter: 'data-cal-gutter',
  col: 'data-cal-col',
  today: 'data-cal-today',
  header: 'data-shell-header',
  main: 'data-shell-main',
  dock: 'data-shell-dock',
  content: 'data-shell-content',
} as const;

export const SEL = {
  view: `[${ATTR.view}]`,
  toolbar: `[${ATTR.toolbar}]`,
  grid: `[${ATTR.grid}]`,
  gutter: `[${ATTR.gutter}]`,
  col: `[${ATTR.col}]`,
  today: `[${ATTR.today}]`,
  header: `[${ATTR.header}]`,
  main: `[${ATTR.main}]`,
  dock: `[${ATTR.dock}]`,
} as const;
