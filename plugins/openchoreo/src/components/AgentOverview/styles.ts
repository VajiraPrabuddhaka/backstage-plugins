import { makeStyles } from '@material-ui/core/styles';

/** Styles of the Agent Overview cards, beside the shared overview card shell. */
export const useAgentOverviewStyles = makeStyles(theme => ({
  infoRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    padding: theme.spacing(0.75, 0),
  },
  infoLabel: {
    fontSize: theme.typography.body2.fontSize,
    color: theme.palette.text.secondary,
    fontWeight: 500,
    minWidth: 110,
    flexShrink: 0,
  },
  infoValue: {
    fontSize: theme.typography.body2.fontSize,
    color: theme.palette.text.primary,
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
  mono: {
    fontFamily: 'monospace',
    fontSize: '0.8125rem',
    overflowWrap: 'anywhere',
  },
  caption: {
    display: 'block',
    color: theme.palette.text.secondary,
    fontSize: theme.typography.caption.fontSize,
  },
  section: {
    marginTop: theme.spacing(2),
    '&:first-of-type': {
      marginTop: 0,
    },
  },
  sectionTitle: {
    fontSize: theme.typography.overline.fontSize,
    fontWeight: 600,
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
    color: theme.palette.text.secondary,
    marginBottom: theme.spacing(0.5),
  },
  empty: {
    color: theme.palette.text.secondary,
    fontSize: theme.typography.body2.fontSize,
    padding: theme.spacing(0.5, 0),
  },
  envHeader: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.spacing(1, 2),
    padding: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
    borderRadius: theme.spacing(1),
    backgroundColor: theme.palette.background.default,
  },
  tabs: {
    minHeight: 36,
    marginBottom: theme.spacing(1.5),
    borderBottom: `1px solid ${theme.palette.divider}`,
  },
  tab: {
    minHeight: 36,
    textTransform: 'none',
    minWidth: 0,
    padding: theme.spacing(0.5, 2),
  },
  target: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 3fr)',
    gap: theme.spacing(0.5, 2),
    padding: theme.spacing(1.25, 0),
    borderBottom: `1px solid ${theme.palette.divider}`,
    '&:last-child': {
      borderBottom: 'none',
    },
    [theme.breakpoints.down('sm')]: {
      gridTemplateColumns: 'minmax(0, 1fr)',
    },
  },
  targetName: {
    display: 'flex',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: theme.spacing(0.5),
    fontWeight: 500,
  },
  targetStatus: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    minWidth: 0,
  },
  statusIcon: {
    fontSize: 18,
    flexShrink: 0,
    marginTop: 1,
  },
  resolved: {
    color: theme.palette.success.main,
  },
  pending: {
    color: theme.palette.warning.main,
  },
  unresolved: {
    color: theme.palette.text.disabled,
  },
  toolList: {
    gridColumn: '1 / -1',
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(0.5),
    marginTop: theme.spacing(0.25),
  },
  toolChip: {
    height: 22,
    fontFamily: 'monospace',
    fontSize: '0.75rem',
  },
  promptBox: {
    position: 'relative',
    margin: 0,
    padding: theme.spacing(1.5, 2),
    borderRadius: theme.spacing(1),
    backgroundColor: theme.palette.background.default,
    border: `1px solid ${theme.palette.divider}`,
    fontFamily: 'monospace',
    fontSize: '0.8125rem',
    lineHeight: 1.6,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    color: theme.palette.text.primary,
  },
  promptCollapsed: {
    maxHeight: 260,
    overflow: 'hidden',
    '&::after': {
      content: '""',
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: 64,
      background: `linear-gradient(transparent, ${theme.palette.background.default})`,
    },
  },
  headerActions: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
  },
  volume: {
    padding: theme.spacing(1.25, 0),
    borderBottom: `1px solid ${theme.palette.divider}`,
    '&:last-child': {
      borderBottom: 'none',
    },
  },
  parameter: {
    padding: theme.spacing(0.5, 0),
  },
  volumeHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    marginBottom: theme.spacing(0.5),
  },
  typeChip: {
    height: 20,
    fontSize: '0.75rem',
    fontWeight: 500,
  },
}));
