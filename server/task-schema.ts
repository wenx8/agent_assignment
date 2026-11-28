import { z } from "zod";

// 1 = 高，2 = 中，3 = 低；兼容原项目测试中的数字优先级。
const fields = {
  title: z.string().trim().min(1).max(200),
  dueDate: z.iso.date().nullable().optional(),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullable().optional(),
  effort: z.enum(["small", "medium", "large"]).nullable().optional(),
};

export const createTaskSchema = z.strictObject(fields);
export const updateTaskSchema = createTaskSchema
  .partial()
  .extend({ done: z.boolean().optional() })
  .refine((changes) => Object.keys(changes).length > 0);

export const storedTaskSchema = z.looseObject({
  ...fields,
  id: z.string(),
  done: z.boolean(),
});

export type Task = z.infer<typeof storedTaskSchema>;
export type TaskDetails = Omit<z.infer<typeof createTaskSchema>, "title">;
export type TaskChanges = z.infer<typeof updateTaskSchema>;
