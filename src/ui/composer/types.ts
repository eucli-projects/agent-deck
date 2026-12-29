// 多模态输入框与运行中插话队列的纯净视图类型。

export type ComposerImageAttachment = {
  id: string
  src: string
  name: string
  mimeType?: string
  sizeBytes?: number
}

export type ComposerInterjectionAttachmentSummary = {
  id?: string
  name?: string
}

export type ComposerInterjectionItem = {
  id: string
  text: string
  attachments?: readonly ComposerInterjectionAttachmentSummary[]
  createdAt?: number
}
