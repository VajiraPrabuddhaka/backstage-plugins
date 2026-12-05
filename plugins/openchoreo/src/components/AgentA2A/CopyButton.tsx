import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Box, IconButton, Tooltip, Typography } from '@material-ui/core';
import CheckIcon from '@material-ui/icons/Check';
import FileCopyOutlinedIcon from '@material-ui/icons/FileCopyOutlined';
import ErrorOutlineIcon from '@material-ui/icons/ErrorOutline';
import InfoOutlinedIcon from '@material-ui/icons/InfoOutlined';
import ReportProblemOutlinedIcon from '@material-ui/icons/ReportProblemOutlined';
import { useA2AStyles } from './styles';

/** A copy button that says Copied! for a moment once it has copied. */
export const CopyButton = ({
  text,
  label,
}: {
  text: string;
  label: string;
}) => {
  const classes = useA2AStyles();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Tooltip title={copied ? 'Copied!' : `Copy ${label}`}>
      <IconButton size="small" onClick={copy} aria-label={`Copy ${label}`}>
        {copied ? (
          <CheckIcon style={{ fontSize: 16 }} className={classes.copied} />
        ) : (
          <FileCopyOutlinedIcon style={{ fontSize: 16 }} />
        )}
      </IconButton>
    </Tooltip>
  );
};

/** A value, such as a URL, in a box with a copy button. */
export const CopyableValue = ({
  value,
  label,
}: {
  value: string;
  label: string;
}) => {
  const classes = useA2AStyles();
  return (
    <Box className={classes.valueRow}>
      <span className={classes.valueBox}>{value}</span>
      <CopyButton text={value} label={label} />
    </Box>
  );
};

/** A block of code, such as a command, with a copy button in its corner. */
export const CodeBlock = ({ code, label }: { code: string; label: string }) => {
  const classes = useA2AStyles();
  return (
    <Box className={classes.codeFrame}>
      <pre className={classes.code} aria-label={label}>
        {code}
      </pre>
      <Box className={classes.codeCopy}>
        <CopyButton text={code} label={label} />
      </Box>
    </Box>
  );
};

/** A boxed message with an icon: an error, a warning or a note. */
export const Notice = ({
  severity,
  title,
  children,
  action,
}: {
  severity: 'error' | 'warning' | 'info';
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) => {
  const classes = useA2AStyles();
  const icon = {
    error: <ErrorOutlineIcon className={classes.noticeError} />,
    warning: <ReportProblemOutlinedIcon className={classes.noticeWarning} />,
    info: <InfoOutlinedIcon className={classes.noticeInfo} />,
  }[severity];
  return (
    <Box
      className={classes.notice}
      role={severity === 'error' ? 'alert' : 'status'}
    >
      <Box className={classes.noticeIcon}>{icon}</Box>
      <Box flex={1} minWidth={0}>
        <Typography className={classes.noticeTitle}>{title}</Typography>
        {children && (
          <Typography className={classes.noticeMessage} component="div">
            {children}
          </Typography>
        )}
      </Box>
      {action}
    </Box>
  );
};
