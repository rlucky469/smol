export interface MessageSource {
  heading: string;
  title: string;
  url: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: MessageSource[] | null;
  created_at: string;

  htmlContent?: any;
  isStreaming?: boolean;
  feedbackRating?: 'up' | 'down' | null;
  isDeleting?: boolean; 

  // "Show more" on list-style answers (POST /chat/more)
  hasMore?: boolean;
  nextCursor?: string | null;
  loadingMore?: boolean;
  unsaved?: boolean; // id was made up in the browser, the API does not know this message
}

export interface ConversationState {
  currentChatId: string | null;
  messages: Message[];
  loading: boolean;
  error: string | null;
  isConversationLoading: boolean;
  streamingMessage: string;
  nextBefore: string | null;
  hasMore: boolean;
  firstVisible: number; // index of the first message shown; older ones appear on scroll up
  isNewSession: boolean; 
}