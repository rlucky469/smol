import { createReducer, on } from '@ngrx/store';
import * as A from './conversation.actions';
import { ConversationState, Message } from './conversation.models';
import { environment } from '../../../environments/environment';

const PAGE_SIZE = environment.chatMessagesPageSize ?? 50;

export const initialState: ConversationState = {
  currentChatId: null,
  messages: [],
  loading: false,
  error: null,
  isConversationLoading: false,
  streamingMessage: '',
  nextBefore: null,
  hasMore: false,
  firstVisible: 0,
  isNewSession: false,
};

// An answer can arrive after the user has opened another chat: it must not show up there
const isOtherChat = (state: ConversationState, sessionId?: string) =>
  !!sessionId && sessionId !== state.currentChatId;

const addAnswer = (messages: Message[], msg: Message) =>
  messages.some((m) => m.id === msg.id) ? messages : [...messages, msg];

export const conversationReducer = createReducer(
  initialState,

  // Load sidebar 
  on(A.loadConversation, (state, { sessionId }) => ({
    ...state,
    loading: true,
    currentChatId: sessionId,
    messages: [],
    isConversationLoading: false, // a pending answer belongs to the chat that was open before
    streamingMessage: '',
    isNewSession: false,
  })),

  on(A.loadConversationSuccess, (state, { messages, nextBefore }) => {
    const firstVisible = Math.max(0, messages.length - PAGE_SIZE); // show the newest PAGE_SIZE
    return { ...state, loading: false, messages, nextBefore, firstVisible, hasMore: firstVisible > 0 };
  }),

  // Show older messages (already loaded) on scroll up
  on(A.loadMoreMessages, (state) => {
    const firstVisible = Math.max(0, state.firstVisible - PAGE_SIZE);
    return { ...state, firstVisible, hasMore: firstVisible > 0 };
  }),

  on(A.loadConversationFailure, (state, { error }) => ({
    ...state,
    loading: false,
    error,
  })),

  // Load more
  on(A.loadMoreMessagesSuccess, (state, { messages, nextBefore }) => ({
    ...state,
    messages: [
      ...messages.filter((m) => !state.messages.some((x) => x.id === m.id)),
      ...state.messages,
    ],
    nextBefore,
    hasMore: !!nextBefore && messages.length > 0,
  })),

  // setCurrentSession 
  on(A.setCurrentSession, (state, { sessionId }) => ({
    ...state,
    currentChatId: sessionId,
    isNewSession: true,  
  })),

  // Optimistic user message
  on(A.addOptimisticUserMessage, (state, { msg }) => ({
    ...state,
    messages: [...state.messages, msg],
    isConversationLoading: true,
    streamingMessage: '',
  })),

  // Streaming 
  on(A.streamChunk, (state, { sessionId, chunk }) =>
    isOtherChat(state, sessionId)
      ? state
      : { ...state, streamingMessage: state.streamingMessage + chunk }
  ),

  on(A.streamDone, (state, { sessionId, assistantMsg }) =>
    isOtherChat(state, sessionId)
      ? state
      : {
          ...state,
          messages: addAnswer(state.messages, assistantMsg),
          isConversationLoading: false,
          streamingMessage: '',
          isNewSession: false,
        }
  ),

  on(A.sendMessageFailure, (state, { sessionId }) =>
    isOtherChat(state, sessionId)
      ? state
      : { ...state, isConversationLoading: false, streamingMessage: '' }
  ),

  // Regenerate
  on(A.regenerateResponse, (state) => ({
    ...state,
    messages: state.messages.slice(0, -1),
    isConversationLoading: true,
    streamingMessage: '',
  })),

  on(A.regenerateSuccess, (state, { sessionId, assistantMsg }) =>
    isOtherChat(state, sessionId)
      ? state
      : {
          ...state,
          messages: addAnswer(state.messages, assistantMsg),
          isConversationLoading: false,
        }
  ),

  // Show more results: the next page is added to the end of the same message
  on(A.showMoreResults, (state, { messageId }) => ({
    ...state,
    messages: state.messages.map((m) =>
      m.id === messageId ? { ...m, loadingMore: true } : m
    ),
  })),

  on(A.showMoreResultsSuccess, (state, { messageId, answer, sources, hasMore, nextCursor }) => ({
    ...state,
    messages: state.messages.map((m) =>
      m.id === messageId
        ? {
            ...m,
            content: answer ? `${m.content}\n\n${answer}` : m.content,
            sources: [...(m.sources ?? []), ...sources],
            hasMore,
            nextCursor,
            loadingMore: false,
          }
        : m
    ),
  })),

  on(A.showMoreResultsFailure, (state, { messageId }) => ({
    ...state,
    messages: state.messages.map((m) =>
      m.id === messageId ? { ...m, loadingMore: false } : m
    ),
  })),

  // Delete message 
  on(A.deleteMessage, (state, { messageId }) => ({
    ...state,
    messages: state.messages.map((m) =>
      m.id === messageId ? { ...m, isDeleting: true } : m
    ),
  })),

  on(A.deleteMessageSuccess, (state, { messageId }) => {
    const idx = state.messages.findIndex((m) => m.id === messageId);
    return {
      ...state,
      messages: state.messages.filter((m) => m.id !== messageId),
      firstVisible: idx >= 0 && idx < state.firstVisible ? state.firstVisible - 1 : state.firstVisible,
    };
  }),

  on(A.deleteMessageFailure, (state, { messageId }) => ({
    ...state,

    messages: state.messages.map((m) =>
      m.id === messageId ? { ...m, isDeleting: false } : m
    ),
  })),

  // Feedback
  on(A.submitFeedbackSuccess, (state, { messageId, rating }) => ({
    ...state,
    messages: state.messages.map((m) =>
      m.id === messageId ? { ...m, feedbackRating: rating } : m
    ),
  })),

  //  Clear 
  on(A.clearConversation, () => initialState),
);