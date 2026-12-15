import { Comp, ContextMenu } from "medior/components";
import { colors } from "medior/utils/client";
import { CastPersonInfo } from "./cast-person-info";
import { CastActions, CastTarget } from "./cast-types";

interface CastPersonProps {
  actions: CastActions;
  isEnd?: boolean;
  menuId: string;
  subtitle: string | null;
  target: CastTarget;
}

export const CastPerson = Comp(
  ({ actions, isEnd = false, menuId, subtitle, target }: CastPersonProps) => {
    const { person } = target;

    const handleClick = () => {
      if (person.tagId) actions.onTagClick(person.tagId);
      else actions.onLink(target);
    };

    return (
      <ContextMenu
        id={menuId}
        flex={isEnd ? "none" : 1}
        minWidth={0}
        menuItems={
          person.tagId
            ? [
                { icon: "Search", label: "Show Programs", onClick: handleClick },
                { icon: "Link", label: "Change Tag", onClick: () => actions.onLink(target) },
                {
                  color: colors.custom.red,
                  icon: "LinkOff",
                  label: "Unlink Tag",
                  onClick: () => actions.onUnlink(target),
                },
              ]
            : [
                { icon: "Link", label: "Link Tag", onClick: () => actions.onLink(target) },
                ...(actions.canCreate(target)
                  ? [
                      {
                        icon: "Add" as const,
                        label: "Create Tag",
                        onClick: () => actions.onCreate(target),
                      },
                    ]
                  : []),
              ]
        }
      >
        <CastPersonInfo isEnd={isEnd} onClick={handleClick} person={person} subtitle={subtitle} />
      </ContextMenu>
    );
  },
);
