# One image, two Lambda functions: aws.daily.handler and aws.api.handler (chosen in template.yaml).
FROM public.ecr.aws/lambda/python:3.13
# The satellite photo reader needs expat, and the base image lacks it.
RUN dnf install -y expat && dnf clean all
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY engine ./engine
COPY aws ./aws
CMD ["aws.daily.handler"]
