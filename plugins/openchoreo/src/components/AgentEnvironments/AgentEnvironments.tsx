import { Routes, Route } from 'react-router-dom';
import { AgentEnvironmentsList } from './AgentEnvironmentsList';

/**
 * Router for the Agent entity's `/environments` (Deploy) tab.
 *
 * Sub-routes:
 * - `/`: deploy view (canvas and detail panel)
 */
export const AgentEnvironments = () => (
  <Routes>
    <Route path="/" element={<AgentEnvironmentsList />} />
  </Routes>
);
