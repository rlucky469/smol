import { createFeatureSelector, createSelector } from '@ngrx/store';
import { ConversationState } from './conversation.models';

export const selectConversationState =
  createFeatureSelector<ConversationState>('conversation');

// Only the newest part of the chat is shown; older messages appear on scroll up (loadMoreMessages)
export const selectMessages = createSelector(
  selectConversationState,
  (s) => (s.firstVisible > 0 ? s.messages.slice(s.firstVisible) : s.messages)
);

export const selectConversationLoading = createSelector(
  selectConversationState,
  (s) => s.loading
);

export const selectIsConversationLoading = createSelector(
  selectConversationState,
  (s) => s.isConversationLoading
);

export const selectCurrentChatId = createSelector(
  selectConversationState,
  (s) => s.currentChatId
);

export const selectStreamingMessage = createSelector(
  selectConversationState,
  (s) => s.streamingMessage
);

export const selectHasMore = createSelector(
  selectConversationState,
  (s) => s.firstVisible > 0
);

export const selectNextBefore = createSelector(
  selectConversationState,
  (s) => s.nextBefore
);

export const selectIsNewSession = createSelector(
  selectConversationState,
  (s) => s.isNewSession
);