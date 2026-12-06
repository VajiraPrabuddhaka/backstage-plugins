import { Component, ComponentType, MoreVertMenuItem } from '../../types';
import { menuItemsFor } from './MoreVertMenu';

const node = (type: ComponentType): Component => ({
  id: 'node',
  version: '1.0.0',
  type,
  services: {},
  connections: [],
});

const callback = jest.fn();

const menu: MoreVertMenuItem[] = [
  { label: 'Overview', callback },
  {
    label: 'Logs',
    callback,
    componentTypes: [ComponentType.SERVICE, ComponentType.WEB_APP],
  },
  { label: 'Connect', callback, componentTypes: [ComponentType.AGENT] },
];

describe('menuItemsFor', () => {
  it('shows an item on every node unless it names the types of its nodes', () => {
    const labels = (type: ComponentType) =>
      menuItemsFor(node(type), menu).map(item => item.label);

    expect(labels(ComponentType.SERVICE)).toEqual(['Overview', 'Logs']);
    expect(labels(ComponentType.AGENT)).toEqual(['Overview', 'Connect']);
    expect(labels(ComponentType.SCHEDULED_TASK)).toEqual(['Overview']);
  });

  it('shows nothing without a menu', () => {
    expect(menuItemsFor(node(ComponentType.AGENT))).toEqual([]);
  });
});
