import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@material-ui/core';

export interface AgentRemoveDeploymentDialogProps {
  open: boolean;
  environmentName: string;
  isRemoving: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Confirms removing an agent from an environment. Deleting the binding there
 * removes the agent's objects from the data plane, so agents that call it
 * there lose their peer.
 */
export const AgentRemoveDeploymentDialog = ({
  open,
  environmentName,
  isRemoving,
  onCancel,
  onConfirm,
}: AgentRemoveDeploymentDialogProps) => (
  <Dialog
    open={open}
    onClose={() => {
      if (!isRemoving) onCancel();
    }}
    disableEscapeKeyDown={isRemoving}
    maxWidth="sm"
    fullWidth
    aria-labelledby="agent-remove-deployment-dialog-title"
  >
    <DialogTitle id="agent-remove-deployment-dialog-title">
      Remove deployment from {environmentName}?
    </DialogTitle>
    <DialogContent dividers>
      <Typography variant="body2" color="textSecondary" paragraph>
        This deletes the <strong>agent release binding</strong> for{' '}
        <strong>{environmentName}</strong>. As a result:
      </Typography>
      <ul style={{ marginTop: 0, paddingLeft: 20 }}>
        <li>
          <Typography variant="body2" color="textSecondary">
            The agent stops running in {environmentName}, and its objects there
            are removed
          </Typography>
        </li>
        <li>
          <Typography variant="body2" color="textSecondary">
            Agents that call it over A2A in {environmentName} can no longer
            reach it
          </Typography>
        </li>
      </ul>
      <Typography variant="body2" color="textSecondary">
        Its releases are kept, so it can be deployed to {environmentName} again.
      </Typography>
    </DialogContent>
    <DialogActions>
      <Button onClick={onCancel} disabled={isRemoving}>
        Cancel
      </Button>
      <Button
        onClick={onConfirm}
        color="secondary"
        variant="contained"
        disabled={isRemoving}
      >
        {isRemoving ? 'Removing...' : 'Remove deployment'}
      </Button>
    </DialogActions>
  </Dialog>
);
