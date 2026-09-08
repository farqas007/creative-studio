export const EVT = {
  APP_READY: 'app:ready',
  APP_ERROR: 'app:error',

  STATUS: 'status:message',
  STATUS_CLEAR: 'status:clear',

  PROJECT_NEW: 'project:new',
  PROJECT_LOADED: 'project:loaded',
  PROJECT_SAVED: 'project:saved',
  PROJECT_CHANGED: 'project:changed',

  MEDIA_ADDED: 'media:added',
  MEDIA_REMOVED: 'media:removed',
  MEDIA_CHANGED: 'media:changed',

  TIMELINE_CHANGED: 'timeline:changed',
  TIMELINE_TIME: 'timeline:time',
  TIMELINE_PLAY: 'timeline:play',
  TIMELINE_PAUSE: 'timeline:pause',
  TIMELINE_SEEK: 'timeline:seek',

  SELECTION_CHANGED: 'selection:changed',

  HISTORY_CHANGED: 'history:changed',
  HISTORY_UNDO: 'history:undo',
  HISTORY_REDO: 'history:redo',

  TOOL_CHANGED: 'tool:changed',

  UI_READY: 'ui:ready',
  UI_PANEL_TOGGLE: 'ui:panel:toggle',
};

export default EVT;