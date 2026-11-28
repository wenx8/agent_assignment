import type OpenAI from "openai";
import { createTaskSchema, updateTaskSchema } from "./task-schema.ts";

const title = { type: "string", description: "任务名称，1至200个字符" };
const metadata = {
  dueDate: { type: ["string", "null"], description: "截止日期 YYYY-MM-DD，null 清除" },
  priority: { type: ["integer", "null"], enum: [1, 2, 3, null], description: "1高、2中、3低，null 清除" },
  effort: { type: ["string", "null"], enum: ["small", "medium", "large", null], description: "小、中、大工作量，null 清除" },
};

export const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  { type: "function", function: {
    name: "create_task", description: "创建一条待办任务；未指定的属性可省略",
    parameters: { type: "object", properties: { title, ...metadata }, required: ["title"], additionalProperties: false },
  } },
  { type: "function", function: {
    name: "list_tasks", description: "获取全部任务及其真实 ID 和属性",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  } },
  { type: "function", function: {
    name: "list_due_today", description: "查询服务器本地日期今天到期的任务，包括已完成任务",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  } },
  { type: "function", function: {
    name: "update_task", description: "使用本轮 list_tasks 查到的 ID 更新任务；只传用户要求修改的字段",
    parameters: { type: "object", properties: {
      id: { type: "string" }, title, done: { type: "boolean", description: "true 完成，false 恢复待办" }, ...metadata,
    }, required: ["id"], additionalProperties: false },
  } },
  { type: "function", function: {
    name: "delete_task", description: "使用本轮 list_tasks 查到的 ID 删除任务",
    parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
  } },
];

export function localDate(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export interface ToolState {
  knownIds: Set<string>;
  mutationUncertain: boolean;
  today: string;
}

export function createToolState(today = localDate()): ToolState {
  return { knownIds: new Set(), mutationUncertain: false, today };
}

class HttpError extends Error {}

async function request(baseURL: string, method: string, path = "", body?: object): Promise<unknown> {
  const response = await fetch(baseURL + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    // 4xx 是明确的拒绝；5xx 可能发生在写入之后，不能假定未执行。
    const message = `任务接口错误 ${response.status}: ${data?.error || "请求失败"}`;
    if (response.status >= 400 && response.status < 500) throw new HttpError(message);
    throw new Error(message);
  }
  return response.status === 204 ? null : await response.json();
}

export async function executeTool(
  name: string,
  rawArguments: string,
  state: ToolState,
  baseURL = `http://127.0.0.1:${Number(process.env.PORT || 3000)}/api/tasks`,
): Promise<string> {
  let writeStarted = false;
  try {
    const args: unknown = JSON.parse(rawArguments);
    if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("工具参数必须为对象");
    const input = args as Record<string, unknown>;
    const mutation = ["create_task", "update_task", "delete_task"].includes(name);
    if (mutation && state.mutationUncertain) throw new Error("上一次写入结果不确定，本轮停止写入，请查询清单确认");
    let data: unknown;
    switch (name) {
      case "create_task": {
        const parsed = createTaskSchema.safeParse(input);
        if (!parsed.success) throw new Error("任务标题或属性无效");
        writeStarted = true;
        data = await request(baseURL, "POST", "", parsed.data);
        break;
      }
      case "list_tasks":
      case "list_due_today": {
        if (Object.keys(input).length) throw new Error("查询工具不接受参数");
        if (name === "list_tasks") state.knownIds.clear();
        const tasks = await request(baseURL, "GET");
        if (!Array.isArray(tasks)) throw new Error("任务清单格式异常");
        if (name === "list_tasks") {
          for (const task of tasks) if (typeof task?.id === "string") state.knownIds.add(task.id);
          data = tasks;
        } else {
          data = { date: state.today, tasks: tasks.filter((task) => task?.dueDate === state.today) };
        }
        break;
      }
      case "update_task":
      case "delete_task": {
        const { id, ...changes } = input;
        if (typeof id !== "string" || !state.knownIds.has(id)) throw new Error("任务 ID 未经本轮查询确认，请先调用 list_tasks");
        const path = "/" + encodeURIComponent(id);
        if (name === "update_task") {
          const parsed = updateTaskSchema.safeParse(changes);
          if (!parsed.success) throw new Error("更新字段无效或为空");
          writeStarted = true;
          data = await request(baseURL, "PATCH", path, parsed.data);
        } else {
          if (Object.keys(changes).length) throw new Error("删除工具只接受 ID");
          writeStarted = true;
          await request(baseURL, "DELETE", path);
          state.knownIds.delete(id);
          data = { id, deleted: true };
        }
        break;
      }
      default: throw new Error("未知工具");
    }
    return JSON.stringify({ success: true, data });
  } catch (error) {
    if (writeStarted && !(error instanceof HttpError)) {
      state.mutationUncertain = true;
      state.knownIds.clear();
    }
    return JSON.stringify({
      success: false,
      uncertain: state.mutationUncertain,
      error: error instanceof Error ? error.message : "工具执行失败",
    });
  }
}
