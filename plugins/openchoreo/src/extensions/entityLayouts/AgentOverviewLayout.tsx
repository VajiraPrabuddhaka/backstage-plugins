import Grid from '@material-ui/core/Grid';
import type { EntityContentLayoutProps } from '@backstage/plugin-catalog-react/alpha';
import {
  AgentSummaryCard,
  AgentWiringCard,
  AgentSystemPromptCard,
  AgentWorkspaceCard,
} from '../../components/AgentOverview';
import { EntityWarningStrip } from './EntityWarningStrip';
import { OpenChoreoAboutCard } from '../../components/OpenChoreoAboutCard';
import { ContainedCatalogGraphCard } from '../../components/ContainedCatalogGraphCard';
import { ForeignCardsSection } from './foreignCards';

/**
 * The Agent-kind Overview layout: the agent's summary beside its wiring per
 * environment, then its system prompt and workspace, then the usual About
 * card and relations graph.
 */
export default function AgentOverviewLayout({
  cards,
}: EntityContentLayoutProps) {
  return (
    <Grid container spacing={3} alignItems="stretch">
      <EntityWarningStrip />
      <Grid item md={4} xs={12}>
        <AgentSummaryCard />
      </Grid>
      <Grid item md={8} xs={12}>
        <AgentWiringCard />
      </Grid>
      <Grid item md={8} xs={12}>
        <AgentSystemPromptCard />
      </Grid>
      <Grid item md={4} xs={12}>
        <AgentWorkspaceCard />
      </Grid>
      <Grid item md={6} xs={12}>
        <OpenChoreoAboutCard variant="gridItem" showEditIcon />
      </Grid>
      <Grid item md={6} xs={12}>
        <ContainedCatalogGraphCard height={400} />
      </Grid>
      <ForeignCardsSection cards={cards} />
    </Grid>
  );
}
