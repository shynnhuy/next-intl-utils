export const createNestedObject = (
  obj: { [key: string]: any },
  keys: string[],
) => {
  let current = obj;

  for (const key of keys) {
    if (!current[key]) {
      current[key] = {};
    }
    current = current[key];
  }

  return { obj, lastKey: current };
};
