Put a CSV exported from the Renpho app here (old or new app) and commit it.
The job adds the new weigh-ins to `data/renpho.csv`, rebuilds the website's data
and removes the file from this folder. A file that cannot be read stays here, and
the job reports it.
