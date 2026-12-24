import type { HelpTopic } from "./types";

export const FACE_RECOGNITION_TOPIC: HelpTopic = {
  icon: "Face",
  label: "Face Recognition",
  sections: [
    {
      title: "Finding and Saving Faces",
      entries: [
        {
          label: "Detect and Redetect",
          summary:
            "Finds the faces in a still image and suggests the tag of the closest saved face for each one.",
          details: [
            "A file with saved faces opens with those instead of detecting again. Redetect adds newly found faces and refreshes the ones already listed, keeping their tags.",
            "Each tag is suggested for only one face in an image, the closest match, and never when a listed face already has it. The same tag can still be picked for several faces.",
            "A green box is saved with its tag, a blue box has a tag that isn't saved yet, and a red box has no tag.",
          ],
          shot: "face-recognition",
        },
        {
          label: "Save",
          summary: "Saves the faces that have a tag, and adds those tags to the file.",
          details: [
            "Faces without a tag aren't saved, so clearing a saved face's tag and saving removes that face. The file keeps the tag itself.",
            "Saving is refused when the image, its saved faces, or a chosen tag changed while the window was open.",
          ],
        },
        {
          label: "Detect Faces",
          summary:
            "With several files selected, the hotkey saves every face that gets a suggested tag without asking.",
          details: [
            "Faces already saved keep their tags, and faces without a suggested tag are skipped. Animated files and videos are left out.",
          ],
        },
      ],
    },
    {
      title: "Matching",
      entries: [
        {
          label: "Minimum Face Match",
          summary: "How similar a face must be to a saved one before its tag is suggested.",
          details: [
            "Raise it when faces get the wrong person's tag, and lower it when people you already tagged get no suggestion.",
          ],
        },
        {
          label: "Minimum Face Score",
          summary: "How certain detection must be before something counts as a face.",
          details: ["Lower it to find small, blurred, or turned faces, at the cost of false ones."],
        },
        {
          label: "Model Downloads",
          summary:
            "Lets Medior download the face models from HuggingFace, and it is off by default.",
          details: [
            "The models are kept in a medior-faces folder inside the visual similarity Model Cache Path. With it off, detection fails with a message naming the setting until they are there.",
          ],
        },
      ],
    },
    {
      title: "Keeping Saved Faces",
      entries: [
        {
          label: "Edited and Replaced Files",
          summary:
            "Saved faces keep their place when a transform resizes the image, while cropping or rotating it in the carousel removes them.",
          details: [
            "A copy saved from a transform takes the original's faces, unless the original has changed since or the copy matches a library file with its own saved faces.",
            "A copy saved from a crop or rotation starts with no saved faces.",
          ],
        },
        {
          label: "Merged Files and Tags",
          summary:
            "Merging duplicates copies saved faces when the kept file has none and both files have the same proportions.",
          details: [
            "Merging a tag moves its faces to the kept tag, and deleting a tag removes its faces.",
          ],
        },
        {
          label: "Older Saved Faces",
          summary:
            "Faces saved with an earlier face model never match until the Face Recognition repair finds them in their images again.",
          details: [
            "Faces it can't find keep their box and tag but still never match, and the log names their files and tags.",
          ],
        },
      ],
    },
  ],
};
