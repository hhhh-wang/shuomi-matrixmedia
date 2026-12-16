import { isAbsolute } from "path";
import {
  getFileExtension,
  INLINE_IMAGE_EXTENSIONS,
  parseArticleBlocks,
} from "./articleContent.js";

export function isLocalImage(filePath) {
  return typeof filePath === "string" && isAbsolute(filePath) &&
    INLINE_IMAGE_EXTENSIONS.includes(getFileExtension(filePath));
}

// 素材详情和表单按同一规则判断格式。沿用百家号的解析器，避免把远端正文里的路径交给本地上传流程。
export function canvasTextError({ content, textFormat, richText, platform }) {
  const format = String(textFormat || "plain").trim().toLowerCase();
  if (richText || !["plain", "markdown"].includes(format)) {
    return "暂不支持此正文格式，请在硕米TV中转为纯文本或 Markdown 后重试";
  }
  if (typeof content !== "string" || !content.trim()) {
    return "素材正文为空，请在硕米TV中补充正文后重试";
  }
  const blocks = parseArticleBlocks(content);
  if (blocks.some((block) => block.type === "image" && !block.isRemote)) {
    return "素材正文含本地图片引用，请先移除引用，导入后再从本机或硕米TV插图";
  }
  if (platform === "百家号" && blocks.some((block) => block.type === "image")) {
    return "百家号仅支持本地插图，请先移除远程图片链接，导入后再选择图片";
  }
  return "";
}
