import type { Meta, StoryObj } from '@storybook/svelte-vite';
import EditorSelect from './EditorSelect.svelte';

const meta = {
  title: 'Primitives/EditorSelect',
  component: EditorSelect,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof EditorSelect>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
