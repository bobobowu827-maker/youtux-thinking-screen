export interface Note {
  id: string;
  text: string;
  tSeconds: number;
  createdAt: number;
}

export interface AppState {
  videoUrl: string;
  notes: Note[];
  apiKey: string;
}
