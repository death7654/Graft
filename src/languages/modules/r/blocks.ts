import { idiom } from '../blocks';

export default [
  idiom('outer_assign','{name} <<- {value}','Assign in an enclosing environment, falling back to the global environment.'),
  idiom('outer_right','{value} ->> {name}','Assign from left to right in an enclosing environment.'),
  idiom('pipe','{items} |> {transform}()','Supply the left side as the first argument of a function.'),
  idiom('column_assign','{table}${column} <- {value}','Set a named column of a data frame.'),
  idiom('factor','{name} <- factor({value})','Encode categorical data with levels.'),
  idiom("frame", "{table} <- data.frame({column} = {value})", "Build a data frame with a named column."),
  idiom("summary", "summary({value})", "Inspect a statistical summary."),
  idiom("plot", "plot({value})", "Draw a plot on the active graphics device."),
];
