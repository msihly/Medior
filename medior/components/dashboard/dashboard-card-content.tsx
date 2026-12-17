import { Comp } from "medior/components";
import { DashboardCardContentProps } from "./card-parts";
import {
  ActivityCard,
  ComfyCard,
  DuplicatesCard,
  ImportsCard,
  MirrorCard,
  RepairCard,
  TransformerCard,
} from "./preset-cards";
import { SearchCard } from "./search-card";
import { TaskQueueCard } from "./task-queue-card";

export const DashboardCardContent = Comp(({ card }: DashboardCardContentProps) => {
  if (card.type === "activity") return <ActivityCard card={card} />;
  else if (card.type === "comfy") return <ComfyCard card={card} />;
  else if (card.type === "duplicates") return <DuplicatesCard card={card} />;
  else if (card.type === "imports") return <ImportsCard card={card} />;
  else if (card.type === "mirror") return <MirrorCard card={card} />;
  else if (card.type === "repair") return <RepairCard card={card} />;
  else if (card.type === "search") return <SearchCard card={card} />;
  else if (card.type === "tasks") return <TaskQueueCard card={card} />;
  else return <TransformerCard card={card} />;
});
