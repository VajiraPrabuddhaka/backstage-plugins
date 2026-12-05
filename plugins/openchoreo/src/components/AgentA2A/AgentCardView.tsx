import { useMemo, useState, type ReactNode } from 'react';
import { Box, Chip, Typography } from '@material-ui/core';
import { ToggleButton, ToggleButtonGroup } from '@material-ui/lab';
import CheckCircleOutlineIcon from '@material-ui/icons/CheckCircleOutline';
import RemoveCircleOutlineIcon from '@material-ui/icons/RemoveCircleOutline';
import { Link } from '@backstage/core-components';
import { JsonViewer } from '@openchoreo/backstage-design-system';
import type { A2AAgentCard } from '../../api/OpenChoreoClientApi';
import { useAgentOverviewStyles } from '../AgentOverview/styles';
import { protocolLabel } from './a2aProtocol';
import { summarizeAgentCard, type AgentCardSkill } from './agentCard';
import { CopyButton } from './CopyButton';
import { useA2AStyles } from './styles';

/**
 * Whether a URL from the card can be a link. Only http and https URLs
 * qualify, as the agent writes its own card, and Link throws on a
 * javascript: URL, which would break the whole view.
 */
function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/** A link to a URL from the card, or plain text when it is not a web URL. */
function CardLink({ url, children }: { url: string; children: ReactNode }) {
  return isWebUrl(url) ? <Link to={url}>{children}</Link> : <>{children}</>;
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  const classes = useAgentOverviewStyles();
  return (
    <Box className={classes.infoRow}>
      <Typography className={classes.infoLabel}>{label}</Typography>
      <Box className={classes.infoValue} flex={1}>
        {children}
      </Box>
    </Box>
  );
}

function Modes({ modes }: { modes: string[] }) {
  const classes = useA2AStyles();
  if (modes.length === 0) return <>None declared</>;
  return (
    <Box className={classes.chips}>
      {modes.map(mode => (
        <Chip
          key={mode}
          size="small"
          variant="outlined"
          label={mode}
          className={classes.monoChip}
        />
      ))}
    </Box>
  );
}

function Skill({ skill }: { skill: AgentCardSkill }) {
  const classes = useAgentOverviewStyles();
  const a2a = useA2AStyles();
  const hasModes = skill.inputModes.length > 0 || skill.outputModes.length > 0;
  return (
    <Box className={classes.volume} aria-label={`Skill ${skill.name}`}>
      <Box className={classes.targetName}>
        <Typography
          variant="body2"
          component="span"
          style={{ fontWeight: 600 }}
        >
          {skill.name}
        </Typography>
        <span className={`${a2a.mono} ${a2a.caption}`}>{skill.id}</span>
      </Box>
      {skill.description && (
        <Typography variant="body2" color="textSecondary">
          {skill.description}
        </Typography>
      )}
      {skill.tags.length > 0 && (
        <Box className={a2a.chips} mt={0.75} aria-label="Tags">
          {skill.tags.map(tag => (
            <Chip key={tag} size="small" label={tag} className={a2a.chip} />
          ))}
        </Box>
      )}
      {skill.examples.length > 0 && (
        <Box mt={0.75}>
          <span className={a2a.caption}>Examples</span>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {skill.examples.map(example => (
              <li key={example}>
                <Typography variant="body2">{example}</Typography>
              </li>
            ))}
          </ul>
        </Box>
      )}
      {hasModes && (
        <Typography className={a2a.caption} style={{ marginTop: 6 }}>
          Takes {skill.inputModes.join(', ') || 'the default input modes'} and
          returns {skill.outputModes.join(', ') || 'the default output modes'}
        </Typography>
      )}
    </Box>
  );
}

/**
 * The A2A agent card that an agent serves: its name, version and
 * description, the protocol and interfaces it speaks, its capabilities, the
 * media types it takes and returns, its skills and its security schemes, or
 * the card as JSON. Takes an A2A 1.0 or 0.3 card.
 */
export const AgentCardView = ({ card }: { card: A2AAgentCard }) => {
  const classes = useAgentOverviewStyles();
  const a2a = useA2AStyles();
  const summary = useMemo(() => summarizeAgentCard(card), [card]);
  const json = useMemo(() => JSON.stringify(card, null, 2), [card]);
  const [view, setView] = useState<'details' | 'json'>('details');

  return (
    <Box>
      <Box
        display="flex"
        alignItems="flex-start"
        justifyContent="space-between"
        gridGap={8}
        mb={1}
      >
        <Box display="flex" alignItems="center" flexWrap="wrap" gridGap={8}>
          <Typography variant="h6" component="h3">
            {summary.name ?? 'Unnamed agent'}
          </Typography>
          {summary.version && (
            <Chip
              size="small"
              variant="outlined"
              label={`Version ${summary.version}`}
              className={a2a.chip}
            />
          )}
          <Chip
            size="small"
            variant="outlined"
            color="primary"
            label={protocolLabel(summary.protocol)}
            className={a2a.chip}
          />
        </Box>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={view}
          onChange={(_, next) => next && setView(next)}
          aria-label="Agent card view"
        >
          <ToggleButton value="details" className={a2a.modeButton}>
            Details
          </ToggleButton>
          <ToggleButton value="json" className={a2a.modeButton}>
            JSON
          </ToggleButton>
        </ToggleButtonGroup>
      </Box>

      {view === 'json' ? (
        <Box className={a2a.codeFrame}>
          <JsonViewer value={card} maxHeight="480px" />
          <Box className={a2a.codeCopy}>
            <CopyButton text={json} label="agent card JSON" />
          </Box>
        </Box>
      ) : (
        <>
          {summary.description && (
            <Typography variant="body2" color="textSecondary" paragraph>
              {summary.description}
            </Typography>
          )}
          {summary.provider && (
            <InfoRow label="Provider">
              {summary.provider.url ? (
                <CardLink url={summary.provider.url}>
                  {summary.provider.organization ?? summary.provider.url}
                </CardLink>
              ) : (
                summary.provider.organization ?? 'Not named'
              )}
            </InfoRow>
          )}
          {summary.documentationUrl && (
            <InfoRow label="Documentation">
              <CardLink url={summary.documentationUrl}>
                {summary.documentationUrl}
              </CardLink>
            </InfoRow>
          )}
          <InfoRow label="Interfaces">
            {summary.interfaces.length === 0
              ? 'None declared'
              : summary.interfaces.map(iface => (
                  <Box
                    key={`${iface.protocolBinding}:${iface.url}`}
                    display="flex"
                    alignItems="center"
                    flexWrap="wrap"
                    gridGap={6}
                  >
                    <Chip
                      size="small"
                      label={iface.protocolBinding || 'Unknown binding'}
                      className={a2a.chip}
                    />
                    {iface.protocolVersion && (
                      <span className={a2a.caption}>
                        {iface.protocolVersion}
                      </span>
                    )}
                    <span className={a2a.mono}>{iface.url}</span>
                  </Box>
                ))}
          </InfoRow>
          <InfoRow label="Capabilities">
            <Box className={a2a.chips}>
              {summary.capabilities.map(capability => (
                <Chip
                  key={capability.label}
                  size="small"
                  variant="outlined"
                  className={a2a.chip}
                  icon={
                    capability.enabled ? (
                      <CheckCircleOutlineIcon className={a2a.enabled} />
                    ) : (
                      <RemoveCircleOutlineIcon className={a2a.disabled} />
                    )
                  }
                  label={capability.label}
                  aria-label={`${capability.label}: ${
                    capability.enabled ? 'supported' : 'not supported'
                  }`}
                />
              ))}
            </Box>
            {summary.extensions.length > 0 && (
              <span className={a2a.caption}>
                Extensions: {summary.extensions.join(', ')}
              </span>
            )}
          </InfoRow>
          <InfoRow label="Input modes">
            <Modes modes={summary.defaultInputModes} />
          </InfoRow>
          <InfoRow label="Output modes">
            <Modes modes={summary.defaultOutputModes} />
          </InfoRow>
          {summary.securitySchemes.length > 0 && (
            <InfoRow label="Security">
              {summary.securitySchemes.map(scheme => (
                <Box key={scheme.name}>
                  <span className={a2a.mono}>{scheme.name}</span>
                  {`: ${scheme.summary}`}
                  {scheme.description && (
                    <span className={a2a.caption}>{scheme.description}</span>
                  )}
                </Box>
              ))}
            </InfoRow>
          )}
          <Box className={classes.section} mt={2}>
            <Typography className={classes.sectionTitle} component="h4">
              Skills ({summary.skills.length})
            </Typography>
            {summary.skills.length === 0 ? (
              <Typography className={classes.empty}>
                The card lists no skills.
              </Typography>
            ) : (
              summary.skills.map(skill => (
                <Skill key={skill.id} skill={skill} />
              ))
            )}
          </Box>
        </>
      )}
    </Box>
  );
};
