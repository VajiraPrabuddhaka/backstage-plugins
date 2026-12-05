import { makeStyles } from '@material-ui/core/styles';

const MONO_FONT =
  'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

/** Styles shared by the A2A views of an agent: Connect and the Playground. */
export const useA2AStyles = makeStyles(theme => ({
  mono: {
    fontFamily: MONO_FONT,
    fontSize: '0.8125rem',
    overflowWrap: 'anywhere',
  },
  valueRow: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    minWidth: 0,
  },
  valueBox: {
    flex: 1,
    minWidth: 0,
    padding: theme.spacing(0.75, 1),
    borderRadius: theme.shape.borderRadius,
    backgroundColor: theme.palette.background.default,
    border: `1px solid ${theme.palette.divider}`,
    fontFamily: MONO_FONT,
    fontSize: '0.8125rem',
    overflowWrap: 'anywhere',
  },
  codeFrame: {
    position: 'relative',
  },
  code: {
    margin: 0,
    padding: theme.spacing(1.5, 5, 1.5, 1.5),
    borderRadius: theme.shape.borderRadius,
    backgroundColor: theme.palette.background.default,
    border: `1px solid ${theme.palette.divider}`,
    fontFamily: MONO_FONT,
    fontSize: '0.75rem',
    lineHeight: 1.55,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    maxHeight: 420,
    overflow: 'auto',
    color: theme.palette.text.primary,
  },
  codeCopy: {
    position: 'absolute',
    top: theme.spacing(0.5),
    right: theme.spacing(0.5),
  },
  copied: {
    color: theme.palette.success.main,
  },
  caption: {
    display: 'block',
    color: theme.palette.text.secondary,
    fontSize: theme.typography.caption.fontSize,
  },
  chips: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(0.5),
  },
  chip: {
    height: 22,
    fontSize: '0.75rem',
  },
  monoChip: {
    height: 22,
    fontSize: '0.75rem',
    fontFamily: MONO_FONT,
  },
  modeButton: {
    padding: theme.spacing(0.25, 1.25),
    fontSize: 12,
    lineHeight: 1.4,
    textTransform: 'none',
  },
  enabled: {
    color: theme.palette.success.main,
  },
  disabled: {
    color: theme.palette.text.disabled,
  },
  notice: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: theme.spacing(1.5),
    padding: theme.spacing(1.5, 2),
    borderRadius: theme.spacing(1),
    border: `1px solid ${theme.palette.divider}`,
    backgroundColor: theme.palette.background.default,
  },
  noticeIcon: {
    marginTop: 2,
    flexShrink: 0,
  },
  noticeError: {
    color: theme.palette.error.main,
  },
  noticeWarning: {
    color: theme.palette.warning.main,
  },
  noticeInfo: {
    color: theme.palette.info.main,
  },
  noticeTitle: {
    fontWeight: 600,
    fontSize: theme.typography.body2.fontSize,
  },
  noticeMessage: {
    fontSize: theme.typography.body2.fontSize,
    color: theme.palette.text.secondary,
    overflowWrap: 'anywhere',
  },
}));
