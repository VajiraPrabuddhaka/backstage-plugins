import type { EntityContentLayoutProps } from '@backstage/plugin-catalog-react/alpha';
import { AgentTypeOverviewCard } from '../../components/AgentTypeOverview';
import { TypeFamilyOverviewLayout } from './TypeFamilyOverviewLayout';

export default function AgentTypeOverviewLayout(
  props: EntityContentLayoutProps,
) {
  return (
    <TypeFamilyOverviewLayout
      OverviewCard={AgentTypeOverviewCard}
      cards={props.cards}
    />
  );
}
