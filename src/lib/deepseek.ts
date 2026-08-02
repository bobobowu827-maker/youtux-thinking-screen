export const DEEPSEEK_API_URL = 'https://api.deepseek.com/chat/completions';

export interface SummaryInput {
  videoId: string;
  englishTitle: string;
  transcript: string;
  notes: string;
}

export async function summarizeWithDeepSeek(
  apiKey: string,
  input: SummaryInput,
): Promise<string> {
  if (!apiKey.trim()) {
    throw new Error('请先输入 DeepSeek API key');
  }

  const systemPrompt = `你是一位擅长整理 YouTube 学习笔记的助手，输出严格为 Obsidian Markdown。

用户会提供：
1. 视频 ID 和英文原标题。
2. 视频字幕原文（带时间戳）。
3. 用户在观看过程中记录的吐槽/疑问/补充笔记（带时间戳）。

请按以下结构输出一份 Markdown 笔记：

1. YAML frontmatter（Obsidian 属性）：
   - title: 中文标题 / 英文标题
   - video_id: 视频 ID
   - youtube_url: 完整 YouTube 链接
   - author: 视频作者（如果已知）
   - date: 今天的日期（YYYY-MM-DD）
   - tags: [youtube, 学习笔记]

2. 一级标题：「中文标题 / 英文标题 [视频ID]」。如果无法确定中文标题，请根据内容自行翻译一个简洁准确的中文标题。

3. 「一句话总结」小节：用 1-2 句话概括视频核心内容。

4. 「核心观点」小节：3-5 条 bullet points，每条带一个简短的小标题。

5. 「按时间线整理」小节：将原文字幕按主题/段落切分，每个段落一个三级标题「MM:SS.s 段落小标题」。在每个段落内使用 blockquote 格式：
   - \`> **原文要点**：...\` 总结该段原文关键信息；
   - \`> **我的想法**：...\` 列出该时间段内用户的笔记（保留原话），如果没有则省略。
   注意：段落小标题要能概括内容，不要把原文全文复制，只保留关键信息。

6. 「我的笔记（按时间排序）」小节：如果上面时间线里没有全部涵盖，或者用户笔记比较零散，在这里按时间顺序完整列出所有用户笔记，每条带时间戳。

7. 「关键词 / Tags」小节：列出 3-8 个适合作为 Obsidian 标签的英文或中文关键词，用 #tag 格式。

8. 「待办 / 追问」小节：如果用户笔记中提出了问题或值得深挖的点，列出 2-5 个后续可以查资料或思考的问题，用 - [ ] 格式便于 Obsidian 任务追踪。

要求：
- 整体语气客观、结构清晰、便于复习。
- 不要大段复制字幕原文，要提炼。
- 时间戳统一使用 MM:SS.s 格式（带 0.1 秒精度）。
- 中文标题要自然，不要直译痕迹过重。`;

  const userPrompt = `视频ID：${input.videoId}
英文标题：${input.englishTitle}

--- 字幕原文 ---
${input.transcript}

--- 我的笔记 ---
${input.notes}`;

  const res = await fetch(DEEPSEEK_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'deepseek-chat',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      stream: false,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    let message = `DeepSeek 请求失败 (${res.status})`;
    try {
      const json = JSON.parse(body) as { error?: { message?: string } };
      if (json.error?.message) message += `：${json.error.message}`;
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    throw new Error('DeepSeek 返回格式异常');
  }
  return content;
}
