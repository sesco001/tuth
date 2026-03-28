import { Router, type IRouter, type Request, type Response } from "express";
import {
  listBots,
  getBot,
  deployBot,
  stopBot,
} from "../lib/botManager";

const router: IRouter = Router();

router.get("/bots", (_req: Request, res: Response) => {
  const bots = listBots();
  res.json({ bots });
});

router.get("/bots/:id", (req: Request, res: Response) => {
  const bot = getBot(String(req.params.id));
  if (!bot) {
    res.status(404).json({ error: "not_found", message: "Bot not found" });
    return;
  }
  res.json(bot);
});

router.post("/bots", async (req: Request, res: Response) => {
  const { sessionId, botName, prefix, mode, ownerNumber, config } = req.body as {
    sessionId?: string;
    botName?: string;
    prefix?: string;
    mode?: string;
    ownerNumber?: string;
    config?: Record<string, string>;
  };

  if (!sessionId || typeof sessionId !== "string") {
    res.status(400).json({
      error: "validation_error",
      message: "sessionId is required",
    });
    return;
  }

  if (!ownerNumber || typeof ownerNumber !== "string") {
    res.status(400).json({
      error: "validation_error",
      message: "ownerNumber is required",
    });
    return;
  }

  try {
    req.log.info({ sessionId: sessionId.slice(0, 8) + "...", ownerNumber }, "Deploying bot");
    const bot = await deployBot({ sessionId, botName, prefix, mode, ownerNumber, config });
    res.status(201).json(bot);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Deployment failed";
    req.log.error({ err: message }, "Bot deployment failed");
    res.status(500).json({ error: "deployment_failed", message });
  }
});

router.delete("/bots/:id", (req: Request, res: Response) => {
  const stopped = stopBot(String(req.params.id));
  if (!stopped) {
    res.status(404).json({ error: "not_found", message: "Bot not found" });
    return;
  }
  res.json({ message: `Bot ${req.params.id} stopped and removed` });
});

export default router;
