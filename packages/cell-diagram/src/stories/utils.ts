import styled from '@emotion/styled';
import { action } from '@storybook/addon-actions';
import { ComponentType, MoreVertMenuItem } from '../types';

export const Container = styled.div`
  height: calc(100vh - 40px);
  width: calc(100vw - 40px);
  height: 100svh;
  width: 100svw;
`;

export const PreviewContainer = styled.div`
  height: 250px;
  width: 250px;
`;

export const componentMenu: MoreVertMenuItem[] = [
  {
    label: 'Go to source',
    callback: (...args: [string, string?]) =>
      action('Go to source menu item clicked')(...args),
  },
  {
    label: 'Observe',
    callback: (...args: [string, string?]) =>
      action('Observe menu item clicked')(...args),
  },
];

// The component menu, plus an item that only agent nodes show.
export const agentMenu: MoreVertMenuItem[] = [
  ...componentMenu,
  {
    label: 'Chat',
    componentTypes: [ComponentType.AGENT],
    callback: (...args: [string, string?]) =>
      action('Chat menu item clicked')(...args),
  },
];

export const handleComponentDoubleClick = (componentId: string) => {
  action('component double clicked')(componentId);
};
