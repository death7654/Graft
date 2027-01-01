# Model Lab

Open a dataset, choose Models and pick the column you want to predict. Choose regression for a quantity or classification for a label. Select numeric inputs that would be known before making the prediction. Remove target copies and future information. Graft cannot detect those automatically.

Try a 20% test split. Keep the seed and row order fixed while comparing settings. Rows without a target are excluded. The local worker shuffles before learning feature means and scales from training rows alone. A missing input becomes the training mean. An entirely missing training feature stops the run.

Follow the fixed Fit, Predict and Evaluate pipeline. Compare the dense network with a constant prediction and either nearest centroids or linear regression. Inspect the first held-out example in the layer view. A falling training loss can still coincide with worse test performance.

- Classification compares 2 to 20 training labels. Matrix rows are actual classes and columns are predictions. Precision and recall average classes equally, counting undefined ratios as zero. An unseen test label requires another split or more data.
- Regression reports absolute error, root mean squared error and R². Lower errors are better. Constant test targets have no defined R².

Export the recipe and reload it with the same dataset and column order. Keep a separate copy of the original data. The recipe does not archive rows or trained weights.

Use at least five eligible rows, 1 to 32 numeric inputs, 10 to 50 percent test data, 1 to 16 hidden units and 1 to 100 epochs. Large runs and truncated previews are rejected. Rust ActFunction and NueralNetwork examples guide compatible activation choices. The worker does not execute Rust or import a trained Rust model.
