import { app, shell } from "@electron/remote";
import { Button, Comp, Modal, Text, UniformList, View } from "medior/components";
import { makeClasses, toast } from "medior/utils/client";

const GITHUB_URL = "https://github.com/msihly/Medior";

export interface AboutModalProps {
  onClose: () => void;
}

export const AboutModal = Comp(({ onClose }: AboutModalProps) => {
  const { css } = useClasses(null);

  const handleOpen = async (url: string) => {
    try {
      await shell.openExternal(url);
    } catch (error) {
      toast.error(error.message);
    }
  };

  return (
    <Modal.Container onClose={onClose} width="24rem">
      <Modal.Header>
        <Text preset="title">{"About"}</Text>
      </Modal.Header>

      <Modal.Content align="center" spacing="0.3rem" padding={{ all: "1.5rem 1rem" }}>
        <View
          component="img"
          alt="Medior"
          className={css.logo}
          draggable={false}
          src="./logo.png"
        />

        <Text preset="title" fontSize="1.6em">
          {"Medior"}
        </Text>

        <Text preset="sub-text">{`Version ${app.getVersion()}`}</Text>

        <UniformList row spacing="0.5rem" width="100%" margins={{ top: "1rem" }}>
          <Button
            text="GitHub"
            startNode={
              <View
                component="img"
                alt=""
                className={css.githubMark}
                draggable={false}
                src="./github-mark.svg"
              />
            }
            onClick={() => handleOpen(GITHUB_URL)}
          />

          <Button
            text="Download"
            icon="Download"
            onClick={() => handleOpen(`${GITHUB_URL}/releases/latest/download/Medior.zip`)}
          />
        </UniformList>
      </Modal.Content>

      <Modal.Footer>
        <Button text="Close" icon="Close" onClick={onClose} />
      </Modal.Footer>
    </Modal.Container>
  );
});

const useClasses = makeClasses({
  githubMark: {
    height: "1.15em",
    width: "1.15em",
  },
  logo: {
    marginBottom: "0.5rem",
    width: "7rem",
  },
});
