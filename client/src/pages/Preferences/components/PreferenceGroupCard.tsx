import React from 'react';
import { Card, Typography } from 'antd';

const { Text, Title } = Typography;

interface PreferenceGroupCardProps {
  title: string;
  description: string;
  children: React.ReactNode;
}

const PreferenceGroupCard: React.FC<PreferenceGroupCardProps> = ({
  title,
  description,
  children,
}) => {
  return (
    <Card variant="borderless" className="preferences-group-card">
      <div className="preferences-group-card__header">
        <div>
          <Title level={2} className="preferences-group-card__title">
            {title}
          </Title>
          <Text type="secondary">{description}</Text>
        </div>
      </div>
      {children}
    </Card>
  );
};

export default PreferenceGroupCard;
