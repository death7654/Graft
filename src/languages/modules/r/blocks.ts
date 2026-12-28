import { executable, memberRead } from '../blocks';

export default [
  memberRead('$'),
  executable('outer_assign','outer_assign','{name} <<- {value}','Assign in an enclosing environment, falling back to the global environment.'),
  executable('outer_assign','outer_right','{value} ->> {name}','Assign from left to right in an enclosing environment.'),
  executable('pipe','pipe','{items} |> {transform}()','Supply the left side as the first argument of a function.'),
  executable('column_assign','column_assign','{table}${column} <- {value}','Set a named column of a data frame.'),
  executable('factor','factor','{name} <- factor({value})','Encode categorical data with levels.'),
  executable('frame',"frame", "{table} <- data.frame({column} = {value})", "Build a data frame with a named column."),
  executable('summary',"summary", "summary({value})", "Inspect a statistical summary."),
  executable('plot',"plot", "plot({value})", "Draw a plot on the active graphics device."),
];
