import { NarratorSettings } from '../types/narragol';
import {
  NarrationContext,
  naturalCommentaryComposer,
} from './naturalCommentaryComposer';

export type { NarrationContext };

export function generateNarration(
  ctx: NarrationContext,
  settings: NarratorSettings
): string {
  return naturalCommentaryComposer.compose(ctx, settings);
}
