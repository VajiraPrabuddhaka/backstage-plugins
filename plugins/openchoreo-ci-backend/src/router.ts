import { InputError } from '@backstage/errors';
import express from 'express';
import Router from 'express-promise-router';
import {
  WorkflowService,
  ObservabilityNotConfiguredError,
  type BuildOwner,
} from './services';
import {
  OpenChoreoTokenService,
  createUserTokenMiddleware,
  getUserTokenFromRequest,
  createRequireAuthMiddleware,
} from '@openchoreo/openchoreo-auth';

export async function createRouter({
  workflowService,
  tokenService,
  authEnabled,
}: {
  workflowService: WorkflowService;
  tokenService: OpenChoreoTokenService;
  authEnabled: boolean;
}): Promise<express.Router> {
  const router = Router();
  router.use(express.json());

  // Add middleware to extract and cache user's IDP token from request headers
  router.use(createUserTokenMiddleware(tokenService));

  // Middleware to require authentication for mutating operations
  // When auth is enabled, POST/PUT/PATCH/DELETE operations require a valid user token
  const requireAuth = createRequireAuthMiddleware(tokenService, authEnabled);

  // What a run builds: a Component (componentName) or an Agent (agentName).
  // The run routes below serve both.
  const ownerOf = (query: Record<string, unknown>): BuildOwner | undefined => {
    if (typeof query.componentName === 'string' && query.componentName) {
      return { kind: 'component', name: query.componentName };
    }
    if (typeof query.agentName === 'string' && query.agentName) {
      return { kind: 'agent', name: query.agentName };
    }
    return undefined;
  };

  router.get('/builds', async (req, res) => {
    const { componentName, projectName, namespaceName } = req.query;

    if (!componentName || !projectName || !namespaceName) {
      throw new InputError(
        'componentName, projectName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await workflowService.fetchBuilds(
        namespaceName as string,
        projectName as string,
        componentName as string,
        userToken,
      ),
    );
  });

  router.post('/builds', requireAuth, async (req, res) => {
    const { componentName, projectName, namespaceName, commit } = req.body;

    if (!componentName || !projectName || !namespaceName) {
      throw new InputError(
        'componentName, projectName and namespaceName are required in request body',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await workflowService.triggerBuild(
        namespaceName as string,
        projectName as string,
        componentName as string,
        commit as string | undefined,
        userToken,
      ),
    );
  });

  // The build runs of an Agent, and a route that starts one from the Agent's
  // spec.workflow.
  const requireAgent = (source: Record<string, unknown>) => {
    const { namespaceName, agentName } = source;
    if (!namespaceName || !agentName) {
      throw new InputError('namespaceName and agentName are required');
    }
    return {
      namespaceName: namespaceName as string,
      agentName: agentName as string,
    };
  };

  router.get('/agent-builds', async (req, res) => {
    const { namespaceName, agentName } = requireAgent(req.query);
    res.json(
      await workflowService.fetchAgentBuilds(
        namespaceName,
        agentName,
        getUserTokenFromRequest(req),
      ),
    );
  });

  router.post('/agent-builds', requireAuth, async (req, res) => {
    const { namespaceName, agentName } = requireAgent(req.body);
    res.json(
      await workflowService.triggerAgentBuild(
        namespaceName,
        agentName,
        getUserTokenFromRequest(req),
      ),
    );
  });

  router.get('/workflow-run', async (req, res) => {
    const { projectName, namespaceName, runName } = req.query;
    const owner = ownerOf(req.query);

    if (!owner || !projectName || !namespaceName || !runName) {
      throw new InputError(
        'componentName or agentName, projectName, namespaceName and runName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await workflowService.getWorkflowRun(
        namespaceName as string,
        projectName as string,
        owner,
        runName as string,
        userToken,
      ),
    );
  });

  router.get('/workflow-run-status', async (req, res) => {
    const { projectName, namespaceName, runName } = req.query;
    const owner = ownerOf(req.query);

    if (!owner || !projectName || !namespaceName || !runName) {
      throw new InputError(
        'componentName or agentName, projectName, namespaceName and runName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await workflowService.getWorkflowRunStatus(
        namespaceName as string,
        projectName as string,
        owner.name,
        runName as string,
        userToken,
      ),
    );
  });

  router.get('/workflow-run-logs', async (req, res) => {
    const {
      namespaceName,
      projectName,
      runName,
      hasLiveObservability,
      step,
      sinceSeconds,
    } = req.query;
    const owner = ownerOf(req.query);

    if (!namespaceName || !projectName || !owner || !runName) {
      throw new InputError(
        'namespaceName, projectName, componentName or agentName and runName are required query parameters',
      );
    }

    if (typeof hasLiveObservability !== 'string') {
      throw new InputError(
        'hasLiveObservability is a required query parameter',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    try {
      const entries = await workflowService.fetchWorkflowRunLogs(
        namespaceName as string,
        projectName as string,
        owner.name,
        runName as string,
        hasLiveObservability === 'true',
        {
          step: typeof step === 'string' ? step : undefined,
          sinceSeconds:
            typeof sinceSeconds === 'string'
              ? Number.parseInt(sinceSeconds, 10)
              : undefined,
        },
        userToken,
      );

      res.json(entries);
    } catch (error) {
      if (error instanceof ObservabilityNotConfiguredError) {
        res.status(503).json({
          error: 'ObservabilityNotConfigured',
          message: error.message,
        });
        return;
      }
      throw error;
    }
  });

  router.get('/workflow-run-events', async (req, res) => {
    const { namespaceName, projectName, runName, step, hasLiveObservability } =
      req.query;
    const owner = ownerOf(req.query);

    if (!namespaceName || !projectName || !owner || !runName || !step) {
      throw new InputError(
        'namespaceName, projectName, componentName or agentName, runName and step are required query parameters',
      );
    }

    if (typeof hasLiveObservability !== 'string') {
      throw new InputError(
        'hasLiveObservability is a required query parameter',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    try {
      const entries = await workflowService.fetchWorkflowRunEvents(
        namespaceName as string,
        projectName as string,
        owner.name,
        runName as string,
        hasLiveObservability === 'true',
        step as string,
        userToken,
      );
      res.json(entries);
    } catch (error) {
      if (error instanceof ObservabilityNotConfiguredError) {
        res.status(503).json({
          error: 'ObservabilityNotConfigured',
          message: error.message,
        });
        return;
      }
      throw error;
    }
  });

  router.get('/workflows', async (req, res) => {
    const { namespaceName } = req.query;

    if (!namespaceName) {
      throw new InputError('namespaceName is required query parameter');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await workflowService.fetchWorkflows(namespaceName as string, userToken),
    );
  });

  router.get('/workflow-schema', async (req, res) => {
    const { namespaceName, workflowName } = req.query;

    if (!namespaceName || !workflowName) {
      throw new InputError(
        'namespaceName and workflowName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await workflowService.fetchWorkflowSchema(
        namespaceName as string,
        workflowName as string,
        userToken,
      ),
    );
  });

  router.get('/cluster-workflows', async (req, res) => {
    const userToken = getUserTokenFromRequest(req);

    res.json(await workflowService.fetchClusterWorkflows(userToken));
  });

  router.get('/cluster-workflow-schema', async (req, res) => {
    const { workflowName } = req.query;

    if (!workflowName) {
      throw new InputError('workflowName is required query parameter');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await workflowService.fetchClusterWorkflowSchema(
        workflowName as string,
        userToken,
      ),
    );
  });

  router.patch('/workflow-parameters', requireAuth, async (req, res) => {
    const { namespaceName, projectName, componentName } = req.query;

    if (!namespaceName || !projectName || !componentName) {
      throw new InputError(
        'namespaceName, projectName and componentName are required query parameters',
      );
    }

    const { parameters } = req.body;
    const userToken = getUserTokenFromRequest(req);

    res.json(
      await workflowService.updateComponentWorkflowParameters(
        namespaceName as string,
        projectName as string,
        componentName as string,
        parameters,
        userToken,
      ),
    );
  });

  return router;
}
