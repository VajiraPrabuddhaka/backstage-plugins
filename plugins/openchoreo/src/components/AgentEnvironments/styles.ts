import { alpha, makeStyles } from '@material-ui/core/styles';

const MONO =
  'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

/** Styles of the release diff, shared by the releases dialog and its tests. */
export const useAgentReleaseDiffStyles = makeStyles(theme => ({
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(2),
  },
  summary: {
    color: theme.palette.text.secondary,
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(0.75),
  },
  sectionTitleRow: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
  },
  sectionTitle: {
    fontWeight: 600,
    fontSize: '0.78rem',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  sectionMeta: {
    color: theme.palette.text.secondary,
    fontSize: '0.75rem',
  },
  empty: {
    color: theme.palette.text.secondary,
    fontSize: '0.8rem',
    fontStyle: 'italic',
  },
  entry: {
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(0.5),
    padding: theme.spacing(0.75, 1),
    borderRadius: theme.shape.borderRadius,
    border: `1px solid ${theme.palette.divider}`,
  },
  entryUnchanged: {
    opacity: 0.7,
  },
  entryHeader: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing(1),
  },
  entryName: {
    fontWeight: 500,
    fontSize: '0.85rem',
  },
  entryDetail: {
    color: theme.palette.text.secondary,
    fontSize: '0.8rem',
  },
  change: {
    fontFamily: MONO,
    fontSize: '0.75rem',
    color: theme.palette.text.secondary,
    wordBreak: 'break-word',
  },
  kindChip: {
    height: 18,
    fontSize: '0.68rem',
    fontWeight: 600,
  },
  kindAdded: {
    backgroundColor: alpha(theme.palette.success.main, 0.16),
    color: theme.palette.success.dark,
  },
  kindRemoved: {
    backgroundColor: alpha(theme.palette.error.main, 0.14),
    color: theme.palette.error.dark,
  },
  kindChanged: {
    backgroundColor: alpha(theme.palette.warning.main, 0.18),
    color: theme.palette.warning.dark,
  },
  kindUnchanged: {
    backgroundColor: theme.palette.action.hover,
    color: theme.palette.text.secondary,
  },
  tools: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(0.5),
  },
  tool: {
    height: 20,
    fontSize: '0.7rem',
    fontFamily: MONO,
  },
  toolAdded: {
    borderColor: theme.palette.success.main,
    color: theme.palette.success.dark,
  },
  toolRemoved: {
    borderColor: theme.palette.error.main,
    color: theme.palette.error.dark,
    textDecoration: 'line-through',
  },
  image: {
    fontFamily: MONO,
    fontSize: '0.78rem',
    wordBreak: 'break-all',
  },
  imageRemoved: {
    color: theme.palette.error.dark,
    textDecoration: 'line-through',
  },
  imageAdded: {
    color: theme.palette.success.dark,
  },
  promptBox: {
    fontFamily: MONO,
    fontSize: '0.75rem',
    lineHeight: 1.55,
    border: `1px solid ${theme.palette.divider}`,
    borderRadius: theme.shape.borderRadius,
    backgroundColor: theme.palette.type === 'dark' ? '#1e1e1e' : '#fafafa',
    maxHeight: 360,
    overflow: 'auto',
    padding: theme.spacing(0.5, 0),
  },
  promptLine: {
    display: 'flex',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    padding: theme.spacing(0, 1),
  },
  promptMarker: {
    flexShrink: 0,
    width: '1.5ch',
    userSelect: 'none',
    color: theme.palette.text.secondary,
  },
  promptAdded: {
    backgroundColor: alpha(theme.palette.success.main, 0.14),
  },
  promptRemoved: {
    backgroundColor: alpha(theme.palette.error.main, 0.12),
  },
  promptGap: {
    color: theme.palette.text.secondary,
    fontStyle: 'italic',
    padding: theme.spacing(0.25, 1),
    userSelect: 'none',
  },
}));
