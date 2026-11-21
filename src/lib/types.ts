/** The type of a value in `T`, such as one of a const object's values: `ValueOf<typeof Look>`. */
export type ValueOf<T> = T[keyof T];
