import { z } from 'zod';

export const codeInstructions = 'Edit TSX/CSS on disk. Follow next for more.';
const file = z.string(), boardId = z.string();
const cursor = z.string().optional();
const steps = 'steps: [{hover|click|focus: css}, {key}, {at: ms}]';
const capture = { file, boardId, width: z.number().optional(), height: z.number().optional(), state: z.string().optional(),
  steps: z.array(z.object({}).catchall(z.union([z.string(),z.number()]))).optional() };
export const codeTools = [
  { name: 'list_boards', action: 'boards', readOnly: true, description: 'Projects or boards/system.', schema: z.object({ file: file.optional(), cursor }).strict() },
  { name: 'get_selection', action: 'selection', readOnly: true, description: 'Human pick or null.', schema: z.object({ file }).strict() },
  { name: 'get_screenshot', action: 'capture', readOnly: true, description: `Board/system ${steps}.`,
    schema: z.object({ ...capture, fullPage: z.boolean().optional(), matrix: z.boolean().optional(), format: z.enum(['webp','png']).optional(), maxLongEdge: z.number().int().min(64).max(2400).optional() }).strict() },
  { name: 'check_board', action: 'check', readOnly: true, description: 'Types, lint, render. final replays all states at each size.',
    schema: z.object({ ...capture, boardId: boardId.optional(), final: z.boolean().optional(), cursor }).strict() },
  { name: 'list_comments', action: 'comments', readOnly: true, schema: z.object({ file, boardId: boardId.optional(), cursor }).strict() },
  { name: 'resolve_comment', action: 'resolve', readOnly: false, description: 'Note what changed.', schema: z.object({ file, id: z.string(), note: z.string().max(2000).optional() }).strict() },
];
