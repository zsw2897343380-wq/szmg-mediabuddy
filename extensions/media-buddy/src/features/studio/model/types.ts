export type Voice = {
  id: string;
  timbreNo: string;
  name: string;
  audioIdUrl?: string;
  label?: string;
};

export type Human = {
  id: string;
  digitalHumanNo: string;
  name: string;
  type: string;
  thumbnailIdUrl?: string;
  videoIdUrl?: string;
};

export type ProgressStatus = "COMMIT" | "MAKING" | "SUCCESS" | "FAIL";

export type Progress = {
  taskId: string;
  status: ProgressStatus;
  progress?: number;
  mediaUrl?: string;
  duration?: number;
  msg?: string;
};

export type HistoryItem = {
  id: string;
  taskId: string;
  fileName: string;
  file?: string;
  process: string;
  operatorName?: string;
  createTime: string;
  putStatus?: string;
  duration?: number;
};

export type Ticket = { taskId: string };

export type AudioInput = {
  name: string;
  script: string;
  speed: number;
  timbreKey: string;
  timbreName: string;
  scriptId?: string;
  topicId?: string;
  prodTaskId?: string;
};

export type VideoInput = AudioInput & {
  digitalHumanId: string;
  videoHumanId: string;
  digitalHumanName: string;
  mode: string;
  frameRate?: number;
  sceneMode?: string;
  sceneUrl?: string;
  resolution?: string;
};

export type TaskInput = AudioInput | VideoInput;

export type StudioAction = "restart" | "sync";

export type StudioDraft = { name: string; script: string };

export type StudioQuery = Record<string, string>;
