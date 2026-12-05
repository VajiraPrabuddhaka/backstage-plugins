import { Routes, Route } from 'react-router-dom';
import { AgentEnvironmentsList } from './AgentEnvironmentsList';
import { AgentReleaseDetailsPage } from './AgentReleaseDetailsPage';

/**
 * Router for the Agent entity's `/environments` (Deploy) tab.
 *
 * Sub-routes:
 * - `/`: deploy view (canvas and detail panel)
 * - `/release/:envName`: the runtime of the agent in an environment, as on
 *   the Component Deploy tab: its resource tree, events and pod logs
 */
export const AgentEnvironments = () => (
  <Routes>
    <Route path="/" element={<AgentEnvironmentsList />} />
    <Route path="/release/:envName" element={<AgentReleaseDetailsPage />} />
  </Routes>
);
